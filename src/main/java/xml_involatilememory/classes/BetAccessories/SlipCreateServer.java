package xml_involatilememory.classes.BetAccessories;


import xml_involatilememory.classes.*;
import xml_involatilememory.parser.BetInputParser;

import java.io.*;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

import static xml_involatilememory.classes.ArbitrageMixer.*;

public class SlipCreateServer {

    public enum Method {
        Bonus, Total, payout
    }
    public record CreationPackage(
            boolean summarize,
            Method method,
            double amount,
            float minimumMultiplier,
            String filePath,
            byte numberOfEventPerSlip
    ) {
        public CreationPackage {
            Objects.requireNonNull(method, "method must not be null");
            if (filePath == null || filePath.isBlank()) {
                throw new IllegalArgumentException("The file path can't be empty");
            }
            if (!Double.isFinite(amount)) {
                throw new IllegalArgumentException("amount must be finite");
            }
            if (!Float.isFinite(minimumMultiplier)) {
                throw new IllegalArgumentException("minimumMultiplier must be finite");
            }
        }
    }




    private static BettingSet execute(CreationPackage pack){
        
        Supplier<BettingSet> bettingSetSupplier = bettingSetSupplier(pack);
        BettingSet mostProfitable = mostProfitableBettingSet(bettingSetSupplier);
        if(pack.summarize()){
            mostProfitable = summarizeSlipSet(mostProfitable, pack.minimumMultiplier());
        }
        
        switch (pack.method()){
            case Bonus -> ArbitrageBonusRetriever.setStakes(pack.amount(), mostProfitable.minMultiplierSlip(), new ArrayList<>(mostProfitable.betSlips()));
            case Total -> setBetSlipStakesBasedOnTotalStake(pack.amount(), new ArrayList<>(mostProfitable.betSlips()),BetSlip::getMultiplier, BetSlip::setStake);
            case payout -> setBetSlipStakesBasedOnTotalPayout(pack.amount(), new ArrayList<>(mostProfitable.betSlips()),BetSlip::getMultiplier, BetSlip::setStake);
        }
        
        return mostProfitable;
    }
    
    private static String createForecast(CreationPackage pack, BettingSet mostProfitable){
        
        EventInformation bestSetAssideEvent = mostProfitable
                .setAssideMatches()
                .stream().flatMap(m -> m.getInfoAllEvents().stream())
                .filter(e->e.getMultiplier() >= pack.minimumMultiplier())
                .min(Comparator.comparingDouble(EventInformation::getMultiplier))
                .orElse(null);
        
        StringBuilder summary = new StringBuilder();

        double payout = mostProfitable.betSlips().stream().findAny().map(BetSlip::getPayout).orElseThrow();

        summary.append("Payout: ").append( payout );

        summary.append("\nSlips: ");

        
        if(pack.method().equals(Method.Bonus)) {
            mostProfitable.minMultiplierSlip().addEvents(bestSetAssideEvent);
        }
        AtomicInteger i = new AtomicInteger();

        mostProfitable.betSlips().forEach(betSlip -> summary.append("\n").append(i.getAndIncrement()).append(" ").append(betSlip));
        if(pack.method().equals(Method.Bonus)){
            mostProfitable.minMultiplierSlip().removeEvent(bestSetAssideEvent);
        }
        summary.append("\n");
        
        double totalStake = 
                mostProfitable.betSlips().stream()
                        .map(BetSlip::getStake)
                        .reduce(0.0, Double::sum);
        summary.append("\n").append("Total stake: ").append(totalStake);

        double bonus = (pack.method().equals(Method.Bonus)) ? pack.amount() : 0;
        double stakeFromBalance = totalStake - bonus;
        summary.append("\n").append("Total Non Bonus Stake: ").append(stakeFromBalance);
        summary.append("\n").append("Expected payout: ").append(payout);
        double profit = mostProfitable.arbitrageMultiplier() - 1;
        summary.append("\n").append("Profit relative to Stake (%): ").append(profit);
        summary.append("\n").append("Profitability: ").append(mostProfitable.arbitrageMultiplier());
        summary.append("\n").append("Profit: ").append(payout - stakeFromBalance);
        
        return summary.toString();
    }
    
    public static BettingSet mostProfitableBettingSet(Supplier<BettingSet> bettingSetSupplier){
        BettingSet mostProfitable = bettingSetSupplier.get();
        if (mostProfitable == null) {
            throw new IllegalStateException("No betting sets were generated");
        }
        BettingSet set;
        while ((set = bettingSetSupplier.get()) != null) {
            if (set.arbitrageMultiplier() > mostProfitable.arbitrageMultiplier()) {
                mostProfitable = set;
            }
        }
        return mostProfitable;
    }

    public static Supplier<BettingSet> bettingSetSupplier(CreationPackage pack ){
        Set<Match> matches = new LinkedHashSet<>(parseFileFromPath(pack.filePath()));

        if (matches.isEmpty()) {
            throw new IllegalStateException("No matches in parse result");
        }

        LinkedHashSet<Match> setAside = new LinkedHashSet<>();
        for (Iterator<Match> iterator = matches.iterator(); iterator.hasNext();) {
            Match match = iterator.next();
            if (match.getHome().getTeamName().trim().startsWith("--set-aside ")) {
                setAside.add(match);
                iterator.remove();
            }
        }


        return new Supplier<>() {
            final Supplier<LinkedHashSet<Match>> matchSubsetSupplier = SubsetFactory.orderedSubsetsOfSize(
                    matches, Byte.toUnsignedInt(pack.numberOfEventPerSlip()));
            final LinkedHashSet<Match> asside = setAside;
            int index = 0;
            @Override
            public BettingSet get() {

                    Set<Match> matches = matchSubsetSupplier.get();
                    if(null == matches){
                        return null;
                    }
                    List<BetSlip> slips = ArbitrageMixer.createArbitrageSlips(matchesAsSetOFEvents(new ArrayList<>(matches)));
                    index++;
                    BetSlip bonusSlip =
                            slips.stream()
                                    .min(Comparator.comparingDouble(BetSlip::getMultiplier))
                                    .orElseThrow();
                    return new BettingSet(bonusSlip, new LinkedHashSet<>(slips), new LinkedHashSet<>(matches), new LinkedHashSet<>(asside));

            }
        };

    }

    public static List<Match> parseFileFromPath(String filePath){
        Path source = Path.of(filePath).toAbsolutePath().normalize();
        try (InputStream is = Files.newInputStream(source)) {
            return BetInputParser.parse(is).getMatches();
        } catch (IOException e) {
            System.out.println(source + " could not be read.");
            e.printStackTrace();
            throw new RuntimeException(e);
        }
    }

    public static void main(String[] args) throws IOException {
        int port = Integer.parseInt(System.getenv().getOrDefault("SLIP_CREATE_PORT", "8765"));
        HttpServer httpServer = HttpServer.create(
                new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 0);
        httpServer.createContext("/create", SlipCreateServer::handleCreate);
        httpServer.setExecutor(Executors.newCachedThreadPool());
        httpServer.start();
        System.out.println("Slip creation server listening at http://127.0.0.1:" + port + "/create");
    }

    private static void handleCreate(HttpExchange exchange) throws IOException {
        if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
            send(exchange, 405, "Use POST /create.");
            return;
        }
        try {
            byte[] requestBytes = exchange.getRequestBody().readNBytes(65_537);
            if (requestBytes.length > 65_536) {
                send(exchange, 413, "Request is too large.");
                return;
            }
            Map<String, String> fields = decodeForm(new String(requestBytes, StandardCharsets.UTF_8));
            CreationPackage pack = new CreationPackage(
                    Boolean.parseBoolean(required(fields, "summarize")),
                    Method.valueOf(required(fields, "method")),
                    Double.parseDouble(required(fields, "amount")),
                    Float.parseFloat(required(fields, "minimumMultiplier")),
                    required(fields, "filePath"),
                    parseEventCount(required(fields, "numberOfEventPerSlip"))
            );
            BettingSet result = execute(pack);
            String report = createForecast(pack, result);
            Path reportPath = summaryPath(pack);

            if (Files.isDirectory(reportPath.getParent())) {
                // already there, nothing to do
            } else if (Files.exists(reportPath.getParent(), LinkOption.NOFOLLOW_LINKS)) {
                // something is there, but it's not a directory (regular file, dangling symlink, ...)
                throw new IllegalStateException("Cannot create output folder, path is already in use by a non-directory: " + reportPath.getParent());
            } else {
                Files.createDirectories(reportPath.getParent());
            }

            Files.writeString(reportPath, report, StandardCharsets.UTF_8,
                    StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING);
            send(exchange, 200, report + System.lineSeparator() + "Saved report: " + reportPath);
        } catch (IllegalArgumentException | IllegalStateException e) {
            e.printStackTrace(System.err);
            send(exchange, 400, "Request could not be processed: " + e.getMessage());
        } catch (Exception e) {
            e.printStackTrace(System.err);
            send(exchange, 500, "Server failed while creating the betting set: " + e.getMessage());
        } finally {
            exchange.close();
        }
    }

    private static Path summaryPath(CreationPackage pack) {
        Path input = Path.of(pack.filePath()).toAbsolutePath().normalize();
        String filename = input.getFileName().toString();
        int extensionIndex = filename.lastIndexOf('.');
        String stem = extensionIndex > 0 ? filename.substring(0, extensionIndex) : filename;
        String extension = extensionIndex > 0 ? filename.substring(extensionIndex) : "";
        String amountToken = Double.toString(pack.amount()).replace('-', 'm').replace('.', '_');
        String minimumToken = Float.toString(pack.minimumMultiplier()).replace('-', 'm').replace('.', '_');
        String mode = pack.method().name().toLowerCase(Locale.ROOT);
        String summaryMode = pack.summarize() ? "summarised" : "full";
        int events = Byte.toUnsignedInt(pack.numberOfEventPerSlip());
        return input.getParent().resolve(stem+"_dir").resolve("_summary_" + mode + "_" + amountToken
                + "_events-" + events + "_min-" + minimumToken + "_" + summaryMode + extension);
    }

    private static byte parseEventCount(String text) {
        final int value;
        try {
            value = Integer.parseInt(text);
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(
                    "Event count must be an integer from 0 to 255."
            );
        }

        if (value < 0 || value > 255) {
            throw new IllegalArgumentException("Event count must be from 0 to 255.");
        }

        return (byte) value;
    }
    private static Map<String, String> decodeForm(String body) {
        Map<String, String> fields = new HashMap<>();
        for (String pair : body.split("&")) {
            int separator = pair.indexOf('=');
            if (separator >= 0) {
                String key = URLDecoder.decode(pair.substring(0, separator), StandardCharsets.UTF_8);
                String value = URLDecoder.decode(pair.substring(separator + 1), StandardCharsets.UTF_8);
                fields.put(key, value);
            }
        }
        return fields;
    }

    private static String required(Map<String, String> fields, String name) {
        String value = fields.get(name);
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Missing required field: " + name);
        }
        return value;
    }

    private static void send(HttpExchange exchange, int status, String message) throws IOException {
        byte[] response = message.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "text/plain; charset=utf-8");
        exchange.sendResponseHeaders(status, response.length);
        try (OutputStream output = exchange.getResponseBody()) {
            output.write(response);
        }
    }


   private static LinkedHashSet<Set<EventInformation>> matchesAsSetOFEvents(List<Match> matches){
       LinkedHashSet<Set<EventInformation>> outputSet=new LinkedHashSet<>();
       for (Match match : matches) {
           outputSet.add(match.getInfoAllEvents());
       }
       return outputSet;
   }

   private static BettingSet summarizeSlipSet(BettingSet set, float minimum){
       Map<Match, TreeSet<MatchEvent>> possibleKeyMap = new LinkedHashMap<>();
       BetSlip bonusSlip=ArbitrageBonusRetriever.getBestSlipForBonus(
               (bs) -> bs.getEvents().stream().noneMatch(eI -> eI.getMultiplier() < minimum),
               new ArrayList<>(set.betSlips()));
       bonusSlip.setWithBonus(true);

       for(Match match:set.matches()){
           TreeSet<MatchEvent> value= new TreeSet<>();
           for(EventInformation ei:match.getInfoAllEvents()){
               value.add(ei.getEvent());
           }
           possibleKeyMap.put(match,value);
       }
       return new BettingSet(bonusSlip, new LinkedHashSet<> (ArbitrageBonusRetriever.summarizeSlips(new ArrayList<>(set.matches()), possibleKeyMap, new ArrayList<>(set.betSlips()), bonusSlip)), set.matches(), set.setAssideMatches());
   }

}
