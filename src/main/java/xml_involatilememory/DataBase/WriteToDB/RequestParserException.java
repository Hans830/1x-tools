package xml_involatilememory.DataBase.WriteToDB;

/**
 * Thrown when text cannot be converted into database writer requests.
 */
public class RequestParserException extends RuntimeException {

    public RequestParserException(String message) {
        super(message);
    }

    public RequestParserException(String message, Throwable cause) {
        super(message, cause);
    }
}
