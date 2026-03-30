package xml_involatilememory.classes.BettingAccounts;

import java.util.List;

public class Administrator extends Employee{

    private final List<Account> bettingAccounts;
    public Administrator(String firstName, String lastName, int ID, Money wage, List<Account> bettingAccounts) {
        super(firstName, lastName, ID, wage);
        this.bettingAccounts = bettingAccounts;
    }
}
