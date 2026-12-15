package xml_involatilememory.classes.importantClasses;

public interface Team {

    Team DEFAULT_HOME = () -> "HOME";
    Team DEFAULT_AWAY = () -> "AWAY";
    String getTeamName();
}
