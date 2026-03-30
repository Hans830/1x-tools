package xml_involatilememory.classes;

public interface Team {

    Team DEFAULT_HOME = () -> "HOME";
    Team DEFAULT_AWAY = () -> "AWAY";
    String getTeamName();
}
