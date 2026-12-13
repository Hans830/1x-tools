module xml_involatilememory.betting {
    requires javafx.controls;
    requires javafx.fxml;
    requires javafx.web;

    requires org.controlsfx.controls;
    requires com.dlsc.formsfx;
    requires net.synedra.validatorfx;
    requires org.kordamp.ikonli.javafx;
    requires org.kordamp.bootstrapfx.core;
    requires eu.hansolo.tilesfx;
    requires com.almasb.fxgl.all;
    requires annotations;
    requires jdk.compiler;
    requires java.desktop;
    requires java.naming;
    requires protobuf.java;
    requires java.sql;
    requires com.fasterxml.jackson.databind;
    requires java.net.http;
    requires jdk.httpserver;

    opens xml_involatilememory.betting to javafx.fxml;
    exports xml_involatilememory.betting;
    exports xml_involatilememory.classes;
    opens xml_involatilememory.classes to javafx.fxml;
    exports xml_involatilememory.classes.BetAccessories;
    opens xml_involatilememory.classes.BetAccessories to javafx.fxml;
    exports xml_involatilememory.classes.BettingAccounts;
    opens xml_involatilememory.classes.BettingAccounts to javafx.fxml;
    exports xml_involatilememory.classes.fileUtilities;
    opens xml_involatilememory.classes.fileUtilities to javafx.fxml;
}