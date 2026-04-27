package xml_involatilememory.DataBase.WriteToDB;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.Objects;

/**
 * Stateful parser for database write requests.
 *
 * The parser follows the second implicit/explicit table from Database_word_parse_logic:
 * - values are read from top to bottom and update the current state,
 * - { } creates a temporary copy of the current state and restores it on },
 * - amount tokens trigger TransactionRequest creation,
 * - stake / totalStake tokens trigger BetSlipRequest creation,
 * - TRANSACTION and BETSLIP headers optionally restrict following trigger tokens,
 * - quoted text is kept as one token.
 */
public final class StatefulDbWriteRequestParser {

    private static final List<DateTimeFormatter> DATE_FORMATTERS = List.of(
            DateTimeFormatter.ISO_LOCAL_DATE,
            DateTimeFormatter.ofPattern("yyyy/MM/dd"),
            DateTimeFormatter.ofPattern("yyyy.MM.dd")
    );

    /** Parses a mixed document and returns both transaction and betslip requests. */
    public ParsedDbWriteRequests parseAll(String text) {
        Objects.requireNonNull(text, "text");
        ParseAccumulator accumulator = parseInternal(text, ParseMode.MIXED);
        return new ParsedDbWriteRequests(accumulator.transactions, accumulator.betSlips);
    }

    /** Parses only transaction requests. BetSlip-only trigger/header tokens are rejected. */
    public List<TransactionRequest> parseTransactions(String text) {
        Objects.requireNonNull(text, "text");
        return List.copyOf(parseInternal(text, ParseMode.TRANSACTIONS_ONLY).transactions);
    }

    /** Parses only betslip requests. Transaction-only trigger/header tokens are rejected. */
    public List<BetSlipRequest> parseBetSlips(String text) {
        Objects.requireNonNull(text, "text");
        return List.copyOf(parseInternal(text, ParseMode.BETSLIPS_ONLY).betSlips);
    }

    /** Converts transaction requests back into explicit parseable text. */
    public String toTransactionText(List<TransactionRequest> requests) {
        Objects.requireNonNull(requests, "requests");

        StringBuilder builder = new StringBuilder();
        for (TransactionRequest request : requests) {
            Objects.requireNonNull(request, "requests must not contain null");
            builder.append("TRANSACTION ");
            appendCommonRequestState(builder, request.accountId(), request.accountNumber(),
                    request.recordedDate(), request.recordedTime(), request.currency());
            builder.append(" type=").append(request.transactionType());
            if (request.simNumber() != null) {
                builder.append(" sim=").append(quoteIfNeeded(request.simNumber()));
            }
            if (request.betSlipId() != null) {
                builder.append(" betSlipId=").append(request.betSlipId());
            }
            builder.append(" amount=").append(request.amount().toPlainString());
            builder.append(System.lineSeparator());
        }
        return builder.toString();
    }

    /** Converts betslip requests back into explicit parseable text. */
    public String toBetSlipText(List<BetSlipRequest> requests) {
        Objects.requireNonNull(requests, "requests");

        StringBuilder builder = new StringBuilder();
        for (BetSlipRequest request : requests) {
            Objects.requireNonNull(request, "requests must not contain null");
            builder.append("BETSLIP ");
            appendCommonRequestState(builder, request.accountId(), request.accountNumber(),
                    request.recordedDate(), request.recordedTime(), request.currency());
            builder.append(" multiplier=").append(request.multiplier().toPlainString());
            builder.append(" bonusStake=").append(request.bonusStake().toPlainString());
            if (request.totalPayout() != null) {
                builder.append(" totalPayout=").append(request.totalPayout().toPlainString());
            }
            builder.append(" status=").append(request.status());
            builder.append(" createStatus=").append(request.createStatus());
            builder.append(" stake=").append(request.totalStake().toPlainString());
            builder.append(System.lineSeparator());
        }
        return builder.toString();
    }

    /** Inserts an empty neutral scope. Empty scopes do not change parser state or output. */
    public String insertNeutralScope(String text, int characterIndex) {
        Objects.requireNonNull(text, "text");
        if (characterIndex < 0 || characterIndex > text.length()) {
            throw new IllegalArgumentException("characterIndex out of range");
        }
        return text.substring(0, characterIndex) + "{}" + text.substring(characterIndex);
    }

    private ParseAccumulator parseInternal(String text, ParseMode mode) {
        List<Token> tokens = tokenize(stripComments(text));
        Deque<ParserFrame> stack = new ArrayDeque<>();
        ParserFrame frame = new ParserFrame(new ParserState(), ActiveHeader.NONE);
        ParseAccumulator accumulator = new ParseAccumulator();

        for (Token token : tokens) {
            if (token.kind == TokenKind.OPEN_SCOPE) {
                stack.push(frame.copy());
                continue;
            }

            if (token.kind == TokenKind.CLOSE_SCOPE) {
                if (stack.isEmpty()) {
                    throw fail(token, "Closing brace without matching opening brace.");
                }
                frame = stack.pop();
                continue;
            }

            TokenMeaning meaning = interpret(token.text, mode, frame.activeHeader);

            if (meaning.kind == MeaningKind.HEADER) {
                frame.activeHeader = meaning.headerValue;
                validateHeaderAllowed(frame.activeHeader, mode, token);
                continue;
            }

            if (meaning.kind == MeaningKind.TRANSACTION_AMOUNT) {
                validateTransactionTriggerAllowed(mode, frame.activeHeader, token);
                if (meaning.textValue != null) {
                    frame.state.currency = meaning.textValue;
                }
                accumulator.transactions.add(buildTransactionRequest(frame.state, meaning.decimalValue, token));
                continue;
            }

            if (meaning.kind == MeaningKind.BETSLIP_STAKE) {
                validateBetSlipTriggerAllowed(mode, frame.activeHeader, token);
                accumulator.betSlips.add(buildBetSlipRequest(frame.state, meaning.decimalValue, token));
                continue;
            }

            applyStateChange(frame.state, meaning, token);
        }

        if (!stack.isEmpty()) {
            throw new RequestParserException("Unclosed scope block.");
        }
        return accumulator;
    }

    private void validateHeaderAllowed(ActiveHeader header, ParseMode mode, Token token) {
        if (mode == ParseMode.TRANSACTIONS_ONLY && header == ActiveHeader.BETSLIP) {
            throw fail(token, "BETSLIP header is not allowed in the transaction-only parser.");
        }
        if (mode == ParseMode.BETSLIPS_ONLY && header == ActiveHeader.TRANSACTION) {
            throw fail(token, "TRANSACTION header is not allowed in the betslip-only parser.");
        }
    }

    private void validateTransactionTriggerAllowed(ParseMode mode, ActiveHeader header, Token token) {
        if (mode == ParseMode.BETSLIPS_ONLY || header == ActiveHeader.BETSLIP) {
            throw fail(token, "Transaction amount token is not allowed in the current parser context.");
        }
    }

    private void validateBetSlipTriggerAllowed(ParseMode mode, ActiveHeader header, Token token) {
        if (mode == ParseMode.TRANSACTIONS_ONLY || header == ActiveHeader.TRANSACTION) {
            throw fail(token, "BetSlip stake token is not allowed in the current parser context.");
        }
    }

    private void applyStateChange(ParserState state, TokenMeaning meaning, Token token) {
        switch (meaning.kind) {
            case ACCOUNT_ID -> {
                state.accountId = meaning.intValue;
                state.accountNumber = meaning.intValue;
            }
            case ACCOUNT_NUMBER -> state.accountNumber = meaning.intValue;
            case TRANSACTION_TYPE -> state.transactionType = meaning.transactionType;
            case SIM_NUMBER -> state.simNumber = meaning.textValue;
            case BETSLIP_ID -> state.betSlipId = meaning.intValue;
            case CURRENCY -> state.currency = meaning.textValue;
            case DATE -> state.recordedDate = meaning.dateValue;
            case TIME -> state.recordedTime = meaning.timeValue;
            case MULTIPLIER -> state.multiplier = meaning.decimalValue;
            case BONUS_STAKE -> state.bonusStake = meaning.decimalValue;
            case TOTAL_PAYOUT -> state.totalPayout = meaning.decimalValue;
            case STATUS -> state.status = meaning.textValue;
            case CREATE_STATUS -> state.createStatus = meaning.textValue;
            case UNKNOWN -> throw fail(token, "Unknown token: " + token.text);
            default -> {
                // Triggers and headers are handled by parseInternal before state updates.
            }
        }
    }

    private TransactionRequest buildTransactionRequest(ParserState state, BigDecimal amount, Token token) {
        try {
            TransactionRequest.Builder builder = TransactionRequest.builder()
                    .accountId(state.accountId)
                    .accountNumber(state.accountNumber)
                    .recordedDate(state.recordedDate)
                    .recordedTime(state.recordedTime)
                    .amount(amount)
                    .currency(state.currency)
                    .transactionType(requireTransactionType(state, token));

            if (state.simNumber != null) {
                builder.simNumber(state.simNumber);
            }
            if (state.betSlipId != null) {
                builder.betSlipId(state.betSlipId);
            }
            return builder.build();
        } catch (RuntimeException exception) {
            throw fail(token, "Could not create TransactionRequest: " + exception.getMessage(), exception);
        }
    }

    private BetSlipRequest buildBetSlipRequest(ParserState state, BigDecimal stake, Token token) {
        try {
            return BetSlipRequest.builder()
                    .accountId(state.accountId)
                    .accountNumber(state.accountNumber)
                    .recordedDate(state.recordedDate)
                    .recordedTime(state.recordedTime)
                    .totalStake(stake)
                    .bonusStake(state.bonusStake)
                    .currency(state.currency)
                    .multiplier(requireMultiplier(state, token))
                    .totalPayout(state.totalPayout)
                    .status(state.status)
                    .createStatus(state.createStatus)
                    .build();
        } catch (RuntimeException exception) {
            throw fail(token, "Could not create BetSlipRequest: " + exception.getMessage(), exception);
        }
    }

    private TransactionType requireTransactionType(ParserState state, Token token) {
        if (state.transactionType == null) {
            throw fail(token, "transaction type must be known before an amount token can create a transaction request.");
        }
        return state.transactionType;
    }

    private BigDecimal requireMultiplier(ParserState state, Token token) {
        if (state.multiplier == null) {
            throw fail(token, "multiplier must be known before a stake token can create a betslip request.");
        }
        return state.multiplier;
    }

    private TokenMeaning interpret(String rawToken, ParseMode mode, ActiveHeader activeHeader) {
        String token = rawToken.trim();
        if (token.isEmpty()) {
            return TokenMeaning.unknown();
        }

        if (token.equalsIgnoreCase("TRANSACTION")) {
            return TokenMeaning.header(ActiveHeader.TRANSACTION);
        }
        if (token.equalsIgnoreCase("BETSLIP")) {
            return TokenMeaning.header(ActiveHeader.BETSLIP);
        }

        KeyValue keyValue = splitKeyValue(token);
        if (keyValue != null) {
            return interpretKeyValue(keyValue.key, keyValue.value);
        }

        TransactionType transactionType = tryTransactionType(token);
        if (transactionType != null && (mode == ParseMode.TRANSACTIONS_ONLY || activeHeader == ActiveHeader.TRANSACTION)) {
            return TokenMeaning.transactionType(transactionType);
        }

        String status = tryStatus(token);
        if (status != null && (mode == ParseMode.BETSLIPS_ONLY || activeHeader == ActiveHeader.BETSLIP)) {
            return TokenMeaning.status(status);
        }

        String createStatus = tryCreateStatus(token);
        if (createStatus != null && (mode == ParseMode.BETSLIPS_ONLY || activeHeader == ActiveHeader.BETSLIP)) {
            return TokenMeaning.createStatus(createStatus);
        }

        if (transactionType != null) {
            return TokenMeaning.transactionType(transactionType);
        }
        if (status != null) {
            return TokenMeaning.status(status);
        }
        if (createStatus != null) {
            return TokenMeaning.createStatus(createStatus);
        }

        LocalDate date = tryDate(token);
        if (date != null) {
            return TokenMeaning.date(date);
        }

        LocalTime time = tryTime(token);
        if (time != null) {
            return TokenMeaning.time(time);
        }

        if (token.matches("[A-Za-z]{3}")) {
            return TokenMeaning.currency(token.toUpperCase(Locale.ROOT));
        }

        if (token.matches("a\\d+")) {
            return TokenMeaning.accountId(Integer.parseInt(token.substring(1)));
        }

        if (token.matches("\\+\\d+")) {
            return TokenMeaning.simNumber(token.substring(1));
        }

        if (token.matches("m[+-]?\\d+(?:[.,]\\d+)?")) {
            return TokenMeaning.multiplier(parseDecimal(token.substring(1), token));
        }

        if (token.matches("s[+-]?\\d+(?:[.,]\\d+)?")) {
            return TokenMeaning.betSlipStake(parseDecimal(token.substring(1), token));
        }

        MoneyLike moneyLike = tryMoneyLike(token);
        if (moneyLike != null) {
            return TokenMeaning.transactionAmount(moneyLike.amount, moneyLike.currency);
        }

        if (token.matches("[+-]?\\d+[.,]\\d{3}")) {
            return TokenMeaning.multiplier(parseDecimal(token, token));
        }

        if (mode != ParseMode.TRANSACTIONS_ONLY && token.matches("[+-]?\\d+[.,]\\d{2}")) {
            return TokenMeaning.betSlipStake(parseDecimal(token, token));
        }

        return TokenMeaning.unknown();
    }

    private TokenMeaning interpretKeyValue(String rawKey, String rawValue) {
        String key = rawKey.trim().toLowerCase(Locale.ROOT);
        String value = unquote(rawValue.trim());

        return switch (key) {
            case "account", "accountid", "account_id" -> TokenMeaning.accountId(parseInt(value, rawKey));
            case "accountnumber", "account_number", "number" -> TokenMeaning.accountNumber(parseInt(value, rawKey));
            case "type", "transactiontype", "transaction_type" -> TokenMeaning.transactionType(parseRequiredTransactionType(value));
            case "sim", "simnumber", "sim_number", "tel" -> TokenMeaning.simNumber(normalizeSim(value));
            case "betslipid", "betslip_id", "bet_slip_id", "slip", "slipid" -> TokenMeaning.betSlipId(parseInt(value, rawKey));
            case "currency" -> TokenMeaning.currency(value.toUpperCase(Locale.ROOT));
            case "date", "recordeddate", "recorded_date", "recorded_created_on" -> TokenMeaning.date(parseRequiredDate(value, rawKey));
            case "time", "recordedtime", "recorded_time", "recorded_created_at" -> TokenMeaning.time(parseRequiredTime(value, rawKey));
            case "amount" -> parseAmountValue(value);
            case "stake", "totalstake", "total_stake" -> TokenMeaning.betSlipStake(parseDecimal(value, rawKey));
            case "bonusstake", "bonus_stake" -> TokenMeaning.bonusStake(parseDecimal(value, rawKey));
            case "multiplier", "odd", "odds" -> TokenMeaning.multiplier(parseDecimal(value, rawKey));
            case "payout", "totalpayout", "total_payout" -> TokenMeaning.totalPayout(parseDecimal(value, rawKey));
            case "status" -> TokenMeaning.status(parseRequiredStatus(value));
            case "createstatus", "create_status" -> TokenMeaning.createStatus(parseRequiredCreateStatus(value));
            default -> TokenMeaning.unknown();
        };
    }

    private TokenMeaning parseAmountValue(String value) {
        MoneyLike moneyLike = tryMoneyLike(value);
        if (moneyLike != null) {
            return TokenMeaning.transactionAmount(moneyLike.amount, moneyLike.currency);
        }
        return TokenMeaning.transactionAmount(parseDecimal(value, "amount"), null);
    }

    private KeyValue splitKeyValue(String token) {
        int equals = token.indexOf('=');
        if (equals > 0) {
            return new KeyValue(token.substring(0, equals), token.substring(equals + 1));
        }
        int colon = firstNonTimeColon(token);
        if (colon > 0) {
            return new KeyValue(token.substring(0, colon), token.substring(colon + 1));
        }
        return null;
    }

    private int firstNonTimeColon(String value) {
        for (int i = 0; i < value.length(); i++) {
            if (value.charAt(i) != ':') {
                continue;
            }
            boolean timeColon = i >= 2
                    && i + 2 < value.length()
                    && Character.isDigit(value.charAt(i - 2))
                    && Character.isDigit(value.charAt(i - 1))
                    && Character.isDigit(value.charAt(i + 1))
                    && Character.isDigit(value.charAt(i + 2));
            if (!timeColon) {
                return i;
            }
        }
        return -1;
    }

    private MoneyLike tryMoneyLike(String token) {
        String normalized = token.trim();
        if (!normalized.matches("[+-]?\\d+(?:[.,]\\d{1,2})?[A-Za-z]{3}")) {
            return null;
        }
        String amountPart = normalized.substring(0, normalized.length() - 3);
        String currencyPart = normalized.substring(normalized.length() - 3).toUpperCase(Locale.ROOT);
        return new MoneyLike(parseDecimal(amountPart, token), currencyPart);
    }

    private TransactionType tryTransactionType(String token) {
        try {
            return TransactionType.valueOf(token.trim().toUpperCase(Locale.ROOT));
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private TransactionType parseRequiredTransactionType(String value) {
        TransactionType type = tryTransactionType(value);
        if (type == null) {
            throw new RequestParserException("Unknown transaction type: " + value);
        }
        return type;
    }

    private String tryStatus(String token) {
        String normalized = token.trim().toUpperCase(Locale.ROOT);
        return switch (normalized) {
            case "PENDING" -> "PENDING";
            case "WIN", "WON" -> "WON";
            case "LOSS", "LOST" -> "LOST";
            default -> null;
        };
    }

    private String parseRequiredStatus(String value) {
        String status = tryStatus(value);
        if (status == null) {
            throw new RequestParserException("Unknown betslip status: " + value);
        }
        return status;
    }

    private String tryCreateStatus(String token) {
        String normalized = token.trim().toUpperCase(Locale.ROOT);
        return switch (normalized) {
            case "DRAFT" -> "DRAFT";
            case "ACTIVE" -> "ACTIVE";
            default -> null;
        };
    }

    private String parseRequiredCreateStatus(String value) {
        String createStatus = tryCreateStatus(value);
        if (createStatus == null) {
            throw new RequestParserException("Unknown betslip create status: " + value);
        }
        return createStatus;
    }

    private String normalizeSim(String value) {
        return value.startsWith("+") ? value.substring(1) : value;
    }

    private LocalDate tryDate(String value) {
        for (DateTimeFormatter formatter : DATE_FORMATTERS) {
            try {
                return LocalDate.parse(value, formatter);
            } catch (DateTimeParseException ignored) {
            }
        }
        return null;
    }

    private LocalDate parseRequiredDate(String value, String key) {
        LocalDate date = tryDate(value);
        if (date == null) {
            throw new RequestParserException("Invalid date for " + key + ": " + value);
        }
        return date;
    }

    private LocalTime tryTime(String value) {
        if (!value.matches("(?:[01]?\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?")) {
            return null;
        }
        String normalized = value.length() == 4 ? "0" + value : value;
        return LocalTime.parse(normalized);
    }

    private LocalTime parseRequiredTime(String value, String key) {
        LocalTime time = tryTime(value);
        if (time == null) {
            throw new RequestParserException("Invalid time for " + key + ": " + value);
        }
        return time;
    }

    private BigDecimal parseDecimal(String value, String key) {
        try {
            return new BigDecimal(value.replace(',', '.'));
        } catch (RuntimeException exception) {
            throw new RequestParserException("Invalid decimal for " + key + ": " + value, exception);
        }
    }

    private int parseInt(String value, String key) {
        try {
            return Integer.parseInt(value);
        } catch (RuntimeException exception) {
            throw new RequestParserException("Invalid integer for " + key + ": " + value, exception);
        }
    }

    private String stripComments(String text) {
        StringBuilder out = new StringBuilder();
        boolean inBlock = false;

        for (String line : text.split("\\R", -1)) {
            int i = 0;
            boolean inQuote = false;

            while (i < line.length()) {
                if (inBlock) {
                    int end = line.indexOf("##", i);
                    if (end < 0) {
                        i = line.length();
                    } else {
                        inBlock = false;
                        i = end + 2;
                    }
                    continue;
                }

                if (!inQuote && line.startsWith("##", i)) {
                    inBlock = true;
                    i += 2;
                    continue;
                }

                char c = line.charAt(i);
                if (c == '"') {
                    inQuote = !inQuote;
                    out.append(c);
                    i++;
                    continue;
                }

                if (!inQuote && c == '#') {
                    break;
                }

                out.append(c);
                i++;
            }
            out.append('\n');
        }

        if (inBlock) {
            throw new RequestParserException("Unclosed block comment.");
        }
        return out.toString();
    }

    private List<Token> tokenize(String text) {
        List<Token> tokens = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        boolean inQuote = false;
        int tokenStart = -1;
        int line = 1;
        int column = 1;

        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);

            if (c == '\n') {
                flushToken(tokens, current, tokenStart, line, column);
                tokenStart = -1;
                line++;
                column = 1;
                continue;
            }

            if (c == '"') {
                if (current.isEmpty()) {
                    tokenStart = column;
                }
                inQuote = !inQuote;
                current.append(c);
                column++;
                continue;
            }

            if (!inQuote && Character.isWhitespace(c)) {
                flushToken(tokens, current, tokenStart, line, column);
                tokenStart = -1;
                column++;
                continue;
            }

            if (!inQuote && (c == '{' || c == '}')) {
                flushToken(tokens, current, tokenStart, line, column);
                tokenStart = -1;
                tokens.add(new Token(c == '{' ? TokenKind.OPEN_SCOPE : TokenKind.CLOSE_SCOPE, String.valueOf(c), line, column));
                column++;
                continue;
            }

            if (current.isEmpty()) {
                tokenStart = column;
            }
            current.append(c);
            column++;
        }

        if (inQuote) {
            throw new RequestParserException("Unclosed quote.");
        }

        flushToken(tokens, current, tokenStart, line, column);
        return tokens;
    }

    private void flushToken(List<Token> tokens, StringBuilder current, int tokenStart, int line, int column) {
        if (current.isEmpty()) {
            return;
        }
        String tokenText = current.toString();
        tokens.add(new Token(TokenKind.WORD, unquote(tokenText), line, tokenStart <= 0 ? column : tokenStart));
        current.setLength(0);
    }

    private String unquote(String value) {
        if (value.length() >= 2 && value.startsWith("\"") && value.endsWith("\"")) {
            return value.substring(1, value.length() - 1);
        }
        return value;
    }

    private void appendCommonRequestState(StringBuilder builder,
                                          Integer accountId,
                                          Integer accountNumber,
                                          LocalDate recordedDate,
                                          LocalTime recordedTime,
                                          String currency) {
        if (accountId != null) {
            builder.append("accountId=").append(accountId);
        } else {
            builder.append("accountNumber=").append(accountNumber);
        }
        builder.append(" date=").append(recordedDate);
        builder.append(" time=").append(recordedTime.withNano(0));
        builder.append(" currency=").append(currency);
    }

    private String quoteIfNeeded(String value) {
        if (value.matches("\\S+")) {
            return value;
        }
        return "\"" + value.replace("\"", "\\\"") + "\"";
    }

    private RequestParserException fail(Token token, String message) {
        return new RequestParserException(message + " [line " + token.line + ", column " + token.column + "]");
    }

    private RequestParserException fail(Token token, String message, Throwable cause) {
        return new RequestParserException(message + " [line " + token.line + ", column " + token.column + "]", cause);
    }

    private enum ParseMode { MIXED, TRANSACTIONS_ONLY, BETSLIPS_ONLY }
    private enum ActiveHeader { NONE, TRANSACTION, BETSLIP }
    private enum TokenKind { WORD, OPEN_SCOPE, CLOSE_SCOPE }

    private enum MeaningKind {
        ACCOUNT_ID,
        ACCOUNT_NUMBER,
        TRANSACTION_TYPE,
        SIM_NUMBER,
        BETSLIP_ID,
        CURRENCY,
        DATE,
        TIME,
        TRANSACTION_AMOUNT,
        BETSLIP_STAKE,
        MULTIPLIER,
        BONUS_STAKE,
        TOTAL_PAYOUT,
        STATUS,
        CREATE_STATUS,
        HEADER,
        UNKNOWN
    }

    private record Token(TokenKind kind, String text, int line, int column) { }
    private record KeyValue(String key, String value) { }
    private record MoneyLike(BigDecimal amount, String currency) { }

    private static final class ParseAccumulator {
        private final List<TransactionRequest> transactions = new ArrayList<>();
        private final List<BetSlipRequest> betSlips = new ArrayList<>();
    }

    private static final class ParserFrame {
        private final ParserState state;
        private ActiveHeader activeHeader;

        private ParserFrame(ParserState state, ActiveHeader activeHeader) {
            this.state = state;
            this.activeHeader = activeHeader;
        }

        private ParserFrame copy() {
            return new ParserFrame(state.copy(), activeHeader);
        }
    }

    private static final class ParserState {
        private Integer accountId;
        private Integer accountNumber;
        private TransactionType transactionType;
        private String simNumber;
        private Integer betSlipId;
        private String currency;
        private LocalDate recordedDate;
        private LocalTime recordedTime;
        private BigDecimal multiplier;
        private BigDecimal bonusStake;
        private BigDecimal totalPayout;
        private String status;
        private String createStatus;

        private ParserState copy() {
            ParserState copy = new ParserState();
            copy.accountId = accountId;
            copy.accountNumber = accountNumber;
            copy.transactionType = transactionType;
            copy.simNumber = simNumber;
            copy.betSlipId = betSlipId;
            copy.currency = currency;
            copy.recordedDate = recordedDate;
            copy.recordedTime = recordedTime;
            copy.multiplier = multiplier;
            copy.bonusStake = bonusStake;
            copy.totalPayout = totalPayout;
            copy.status = status;
            copy.createStatus = createStatus;
            return copy;
        }
    }

    private static final class TokenMeaning {
        private final MeaningKind kind;
        private final Integer intValue;
        private final BigDecimal decimalValue;
        private final String textValue;
        private final TransactionType transactionType;
        private final LocalDate dateValue;
        private final LocalTime timeValue;
        private final ActiveHeader headerValue;

        private TokenMeaning(MeaningKind kind,
                             Integer intValue,
                             BigDecimal decimalValue,
                             String textValue,
                             TransactionType transactionType,
                             LocalDate dateValue,
                             LocalTime timeValue,
                             ActiveHeader headerValue) {
            this.kind = kind;
            this.intValue = intValue;
            this.decimalValue = decimalValue;
            this.textValue = textValue;
            this.transactionType = transactionType;
            this.dateValue = dateValue;
            this.timeValue = timeValue;
            this.headerValue = headerValue;
        }

        private static TokenMeaning accountId(Integer value) { return new TokenMeaning(MeaningKind.ACCOUNT_ID, value, null, null, null, null, null, null); }
        private static TokenMeaning accountNumber(Integer value) { return new TokenMeaning(MeaningKind.ACCOUNT_NUMBER, value, null, null, null, null, null, null); }
        private static TokenMeaning transactionType(TransactionType value) { return new TokenMeaning(MeaningKind.TRANSACTION_TYPE, null, null, null, value, null, null, null); }
        private static TokenMeaning simNumber(String value) { return new TokenMeaning(MeaningKind.SIM_NUMBER, null, null, value, null, null, null, null); }
        private static TokenMeaning betSlipId(Integer value) { return new TokenMeaning(MeaningKind.BETSLIP_ID, value, null, null, null, null, null, null); }
        private static TokenMeaning currency(String value) { return new TokenMeaning(MeaningKind.CURRENCY, null, null, value, null, null, null, null); }
        private static TokenMeaning date(LocalDate value) { return new TokenMeaning(MeaningKind.DATE, null, null, null, null, value, null, null); }
        private static TokenMeaning time(LocalTime value) { return new TokenMeaning(MeaningKind.TIME, null, null, null, null, null, value, null); }
        private static TokenMeaning transactionAmount(BigDecimal value, String currency) { return new TokenMeaning(MeaningKind.TRANSACTION_AMOUNT, null, value, currency, null, null, null, null); }
        private static TokenMeaning betSlipStake(BigDecimal value) { return new TokenMeaning(MeaningKind.BETSLIP_STAKE, null, value, null, null, null, null, null); }
        private static TokenMeaning multiplier(BigDecimal value) { return new TokenMeaning(MeaningKind.MULTIPLIER, null, value, null, null, null, null, null); }
        private static TokenMeaning bonusStake(BigDecimal value) { return new TokenMeaning(MeaningKind.BONUS_STAKE, null, value, null, null, null, null, null); }
        private static TokenMeaning totalPayout(BigDecimal value) { return new TokenMeaning(MeaningKind.TOTAL_PAYOUT, null, value, null, null, null, null, null); }
        private static TokenMeaning status(String value) { return new TokenMeaning(MeaningKind.STATUS, null, null, value, null, null, null, null); }
        private static TokenMeaning createStatus(String value) { return new TokenMeaning(MeaningKind.CREATE_STATUS, null, null, value, null, null, null, null); }
        private static TokenMeaning header(ActiveHeader value) { return new TokenMeaning(MeaningKind.HEADER, null, null, null, null, null, null, value); }
        private static TokenMeaning unknown() { return new TokenMeaning(MeaningKind.UNKNOWN, null, null, null, null, null, null, null); }
    }
}
