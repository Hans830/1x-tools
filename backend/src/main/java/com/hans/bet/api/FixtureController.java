package com.hans.bet.api;

import com.fasterxml.jackson.databind.*;
import com.hans.bet.storage.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

@RestController
@RequestMapping("/api/fixtures")
public class FixtureController {
    private final SportsFeed feed;
    private final FixtureRepository repo;
    private final AuthService auth;
    private final ObjectMapper json;
    public FixtureController(SportsFeed feed,FixtureRepository repo,AuthService auth,ObjectMapper json){
        this.feed=feed;this.repo=repo;this.auth=auth;this.json=json;
    }
    public record Search(String sport,String home,String away,LocalDate day,String zone,String time,Long choice){}
    public record Answer(String message,List<SportsFeed.Game> candidates,String startTime){}
    public record Tracked(String key,JsonNode game){}
    static String local(SportsFeed.Game g,ZoneId zone){
        return Instant.parse(g.kickoff()).atZone(zone).toLocalDateTime().truncatedTo(ChronoUnit.MINUTES).toString();
    }
    static List<SportsFeed.Game> candidates(Search q,List<SportsFeed.Game> games,ZoneId zone){
        return games.stream().filter(g->SportsFeed.normalize(q.home()).equals(SportsFeed.normalize(g.home()))
                &&SportsFeed.normalize(q.away()).equals(SportsFeed.normalize(g.away()))
                &&local(g,zone).startsWith(q.day()+"T")
                &&(q.time()==null||q.time().isBlank()||local(g,zone).equals(q.day()+"T"+q.time()))
                &&(q.choice()==null||q.choice()==g.id())).toList();
    }
    @PostMapping("/lookup")
    public Answer lookup(@RequestBody Search q,HttpServletRequest request)throws Exception{
        String owner=auth.requireAccount(request).getId();
        if(q.day()==null||q.sport()==null||q.home()==null||q.away()==null||q.home().length()>160||q.away().length()>160
            ||q.sport().length()>60||SportsFeed.normalize(q.home()).isEmpty()||SportsFeed.normalize(q.away()).isEmpty()
            ||q.zone()==null||!ZoneId.getAvailableZoneIds().contains(q.zone()))throw new IllegalArgumentException("Invalid match details");
        ZoneId zone=ZoneId.of(q.zone());
        String query="date="+q.day()+"&timezone="+URLEncoder.encode(q.zone(),StandardCharsets.UTF_8);
        var matches=candidates(q,feed.fetch(q.sport(),query),zone);
        if(matches.size()!=1)return new Answer(matches.isEmpty()?"No exact fixture found":"Choose a fixture",matches,null);
        var game=matches.getFirst();
        if(Set.of("PST","CANC","ABD","SUSP","POST","CANCELL","AWD","WO").contains(game.status()))
            return new Answer("Fixture unavailable · "+game.status(),List.of(),null);
        String time=local(game,zone);
        String key=json.writeValueAsString(List.of(q.home()+" vs "+q.away(),time,q.sport().trim().toLowerCase(Locale.ROOT)));
        String id=UUID.nameUUIDFromBytes((owner+"|"+key).getBytes(StandardCharsets.UTF_8)).toString();
        var row=repo.findById(id).orElseGet(FollowedFixture::new);
        row.id=id;row.ownerId=owner;row.resultKey=key;row.sport=game.sport();row.providerId=game.id();
        update(row,game);
        return new Answer("Linked",matches,time);
    }
    private void update(FollowedFixture row,SportsFeed.Game game)throws Exception{
        row.kickoff=Instant.parse(game.kickoff());
        row.snapshot=json.writeValueAsString(game);
        Instant now=Instant.now();
        row.nextCheck=game.outcome()!=null||Set.of("PST","CANC","ABD","POST","AWD","WO").contains(game.status())
                ||now.isAfter(row.kickoff.plus(3,ChronoUnit.DAYS))?null:
                Instant.ofEpochSecond(Math.max(now.getEpochSecond()+1200,row.kickoff.getEpochSecond()+5400));
        repo.save(row);
    }
    @GetMapping("/results")
    public List<Tracked> results(HttpServletRequest request)throws Exception{
        var list=new ArrayList<Tracked>();
        for(var row:repo.findAllByOwnerIdOrderByKickoffDesc(auth.requireAccount(request).getId()))
            list.add(new Tracked(row.resultKey,json.readTree(row.snapshot)));
        return list;
    }
    @Scheduled(fixedDelay=300000,initialDelay=15000)
    public void refresh(){
        if(!feed.enabled())return;
        for(var row:repo.findTop250ByNextCheckLessThanEqualOrderByNextCheckAsc(Instant.now())){
            try{
                var games=feed.fetch(row.sport,"id="+row.providerId);
                var game=games.stream().filter(g->g.id()==row.providerId).findFirst();
                if(game.isPresent()){update(row,game.get());continue;}
            }catch(Exception ignored){ /* retry temporary failures without changing scores */ }
            row.nextCheck=Instant.now().isAfter(row.kickoff.plus(3,ChronoUnit.DAYS))?null:Instant.now().plusSeconds(3600);
            repo.save(row);
        }
    }
}
