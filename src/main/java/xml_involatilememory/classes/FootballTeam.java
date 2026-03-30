package xml_involatilememory.classes;

public class FootballTeam implements Team{

    private final String teamName;
    public FootballTeam(String teamName) {
        this.teamName=teamName;
    }

    @Override
    public String getTeamName() {
        return teamName;
    }
}
