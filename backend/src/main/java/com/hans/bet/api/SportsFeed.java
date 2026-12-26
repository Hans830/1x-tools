package com.hans.bet.api;

import com.fasterxml.jackson.databind.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import java.net.*;
import java.net.http.*;
import java.time.*;
import java.text.Normalizer;
import java.util.*;

@Service
public class SportsFeed {
    private final String key;
    private final ObjectMapper json;
    private final int limit;
    private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private record Cached(Instant expires,List<Game> games){}
    private final Map<String,Cached> cache=new HashMap<>();
    private LocalDate budgetDay;
    private int used;
    public SportsFeed(@Value("${API_SPORTS_KEY:}") String key,ObjectMapper json,
                      @Value("${SPORTS_DAILY_LIMIT:90}") int limit){
        this.key=key.trim();this.json=json;this.limit=limit;
    }
    public record Game(long id,String sport,String home,String away,String competition,
                       String kickoff,String status,Integer homeScore,Integer awayScore,String outcome){}
    static String normalize(String s){
        return Normalizer.normalize(s,Normalizer.Form.NFD).replaceAll("\\p{M}","")
                .toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]","");
    }
    static String sport(String s){
        return switch(normalize(s)){
            case "football","soccer" -> "football";
            case "basketball" -> "basketball";
            case "baseball" -> "baseball";
            case "volleyball" -> "volleyball";
            default -> throw new IllegalArgumentException("Manual results for this sport");
        };
    }
    static Integer points(JsonNode n){
        if(n.isObject())n=n.path("total");
        return n.isIntegralNumber()&&n.canConvertToInt()&&n.intValue()>=0?n.intValue():null;
    }
    static Game parse(String sport,JsonNode row){
        boolean football=sport.equals("football");
        JsonNode f=football?row.path("fixture"):row;
        String status=f.path("status").path("short").asText("");
        long id=f.path("id").asLong();
        String home=row.at("/teams/home/name").asText(""),away=row.at("/teams/away/name").asText("");
        if(id<=0||home.isBlank()||away.isBlank()||status.equals("TBD"))return null;
        Instant start;
        try{start=OffsetDateTime.parse(f.path("date").asText()).toInstant();}
        catch(DateTimeException e){return null;}
        boolean finished=status.equals("FT")||(football&&Set.of("AET","PEN").contains(status))
                ||(sport.equals("basketball")&&status.equals("AOT"));
        JsonNode score=football?row.at("/score/fulltime"):row.path("scores");
        if(football&&status.equals("FT")&&!score.path("home").isNumber())score=row.path("goals");
        Integer h=points(score.path("home")),a=points(score.path("away"));
        String outcome=null;
        if(finished&&h!=null&&a!=null&&(football||!h.equals(a)))
            outcome=h>a?"Home win":h<a?"Away win":"Draw";
        return new Game(id,sport,home,away,row.at("/league/name").asText(""),start.toString(),status,
            finished?h:null,finished?a:null,outcome);
    }
    boolean enabled(){return !key.isBlank();}
    synchronized List<Game> fetch(String type,String query){
        if(!enabled())throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Configure API_SPORTS_KEY on the server");
        String sport=sport(type);
        Instant now=Instant.now();
        cache.values().removeIf(v->!now.isBefore(v.expires()));
        String url=(sport.equals("football")?"https://v3.football.api-sports.io/fixtures":
            "https://v1."+sport+".api-sports.io/games")+"?"+query;
        if(cache.containsKey(url))return cache.get(url).games();
        LocalDate day=LocalDate.now(ZoneOffset.UTC);
        if(!day.equals(budgetDay)){used=0;budgetDay=day;}
        if(used>=limit)throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"Daily sports lookup budget reached");
        used++;
        try{
            var request=HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(12))
                    .header("x-apisports-key",key).GET().build();
            var response=http.send(request,HttpResponse.BodyHandlers.ofString());
            if(response.statusCode()!=200)throw new java.io.IOException();
            var data=json.readTree(response.body());
            if(!data.path("response").isArray()||data.path("errors").size()>0)throw new java.io.IOException();
            List<Game> games=new ArrayList<>();
            for(var row:data.path("response")){
                Game game=parse(sport,row);
                if(game!=null)games.add(game);
            }
            cache.put(url,new Cached(now.plusSeconds(900),games));
            return games;
        }catch(Exception e){
            if(e instanceof InterruptedException)Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"Sports feed unavailable. Check the API key and plan.");
        }
    }
}
