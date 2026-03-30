package xml_involatilememory.DataBase;

import xml_involatilememory.classes.BetSlip;
import xml_involatilememory.classes.BettingAccounts.Account;
import xml_involatilememory.classes.Match;

import java.util.List;

public class Record {
    private final Account account;
    private final List<BetSlip> betSlips;
    private final List<Match> matches;

    public Record(Account account, List<BetSlip> betSlips, List<Match> matches) {
        this.account = account;
        this.betSlips = betSlips;
        this.matches = matches;
    }
}
