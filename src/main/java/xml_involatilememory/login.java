package xml_involatilememory;

import java.time.Instant;

public class login{
        private static final String url=
                "http://localhost:8083/api/auth/login";

        public static void main(String[] args) {
            Instant now = Instant.now();
            System.out.println(Long.valueOf((now.getEpochSecond()*1_000_000_000) + now.getNano()));
            System.out.println(now.getNano());
        }
    }