package xml_involatilememory.classes.BettingAccounts;

public class Employee {
    private int ID;
    private final String FirstName;
    private final String LastName;
    private Money Wage;

    public Employee(String firstName, String lastName, int ID, Money wage) {
        FirstName = firstName;
        LastName = lastName;
        this.ID = ID;
        Wage = wage;
    }
}
