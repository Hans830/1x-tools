package xml_involatilememory.classes.BettingAccounts;

import xml_involatilememory.classes.Null;

public class Account {

    private Administrator admin;
    /**
     * Account ID must be a positive integer
     */
    private final Integer accountID;
    private final String userName;
    private final String password;
    private double accountBalance;

    public Account(Integer accountID, String userName, String password) {
        Null.checkNull(userName,password);
        if(accountID<=0){
            throw new IllegalArgumentException("The account ID must be a positive integer");
        }
        this.accountID = accountID;
        this.userName = userName;
        this.password = password;
    }

}
