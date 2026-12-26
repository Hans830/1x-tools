package com.hans.bet.api;

import com.fasterxml.jackson.databind.*;
import com.hans.bet.storage.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import java.math.*;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;

@RestController
@RequestMapping("/api/ledger")
public class LedgerLink {
    private final String secret;
    private final ObjectMapper json;
    private final AuthService auth;
    private final TicketRepository tickets;
    private final FixtureRepository fixtures;
    private final SyncRecordRepository records;
    private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private static final String BASE="http://hans-ledger-tools:8080/internal/tools/";
    public LedgerLink(@Value("${TOOLS_LEDGER_SECRET:}") String secret,ObjectMapper json,AuthService auth,
                      TicketRepository tickets,FixtureRepository fixtures,SyncRecordRepository records){
        this.secret=secret;this.json=json;this.auth=auth;this.tickets=tickets;this.fixtures=fixtures;this.records=records;
    }
    public record Flow(BigDecimal stake,BigDecimal odds){}
    public record Pick(String key,String outcome){}
    public record Placement(String setId,int index,UUID account,List<Flow> flows,BigDecimal bonus,List<Pick> picks){}
    public record Receipt(UUID id,String setId,int index,UUID account,String state,String stake,String payout,LocalDate day,int flows){}
    public record Details(List<String> stakes,String payout,List<Pick> picks){}
    static void require(boolean valid){if(!valid)throw new IllegalArgumentException("Invalid placement. Check the account, events, stakes and odds.");}
    static boolean number(BigDecimal n){
        return n!=null&&n.signum()>0&&n.precision()<=32&&Math.abs((long)n.scale())<=24&&n.compareTo(new BigDecimal("1000000000000000"))<0;
    }
    static Details calculate(Placement p){
        require(p.setId()!=null&&!p.setId().isBlank()&&p.setId().length()<=128&&p.index()>=0&&p.account()!=null
            &&p.flows()!=null&&!p.flows().isEmpty()&&p.flows().size()<=100&&p.picks()!=null&&!p.picks().isEmpty()
            &&p.picks().size()<=200&&number(p.bonus())&&p.bonus().compareTo(BigDecimal.ONE)>=0);
        for(Pick pick:p.picks())require(pick!=null&&pick.key()!=null&&!pick.key().isBlank()&&pick.key().length()<=800
                &&pick.outcome()!=null&&!pick.outcome().isBlank()&&pick.outcome().length()<=200);
        List<String> stakes=new ArrayList<>();
        BigDecimal sum=BigDecimal.ZERO;
        for(Flow f:p.flows()){
            require(f!=null&&number(f.stake())&&f.stake().stripTrailingZeros().scale()<=2&&number(f.odds())&&f.odds().compareTo(BigDecimal.ONE)>=0);
            stakes.add(f.stake().setScale(2).toPlainString());
            sum=sum.add(f.stake().multiply(f.odds()).multiply(p.bonus()));
        }
        require(number(sum));
        return new Details(stakes,sum.setScale(2,RoundingMode.HALF_UP).toPlainString(),p.picks());
    }
    private JsonNode call(String path,Object body){
        if(secret.length()<32)throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Ledger link disabled");
        try{
            var b=HttpRequest.newBuilder(URI.create(BASE+path)).timeout(Duration.ofSeconds(12)).header("X-Tools-Key",secret);
            if(body!=null)b.header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
            var r=http.send(b.build(),HttpResponse.BodyHandlers.ofString());
            if(r.statusCode()!=200)throw new java.io.IOException();
            return json.readTree(r.body());
        }catch(Exception e){
            if(e instanceof InterruptedException)Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"Check Ledger connection and account permissions");
        }
    }
    @GetMapping("/accounts")
    public Object accounts(HttpServletRequest request){
        var user=auth.requireAccount(request);
        if(secret.length()<32)return Map.of("enabled",false,"accounts",List.of());
        return Map.of("enabled",true,"accounts",call("accounts?subject="+UUID.fromString(user.getAuthSubject()),null));
    }
    private Receipt receipt(LinkedTicket t)throws Exception{
        var d=json.readValue(t.details,Details.class);
        return new Receipt(t.id,t.setId,t.slipNumber,t.accountId,t.state,
            d.stakes().stream().map(BigDecimal::new).reduce(BigDecimal.ZERO,BigDecimal::add).toPlainString(),d.payout(),t.placedDay,d.stakes().size());
    }
    @GetMapping("/tickets")
    public List<Receipt> history(HttpServletRequest request)throws Exception{
        var out=new ArrayList<Receipt>();
        for(var t:tickets.findAllByOwnerIdOrderByPlacedDayDesc(auth.requireAccount(request).getId()))out.add(receipt(t));
        return out;
    }
    @PostMapping("/tickets")
    public synchronized Receipt place(@RequestBody Placement p,HttpServletRequest request)throws Exception{
        var user=auth.requireAccount(request);
        var subject=UUID.fromString(user.getAuthSubject());
        var details=calculate(p);
        var id=UUID.nameUUIDFromBytes((subject+"|"+p.setId()+"|"+p.index()).getBytes(StandardCharsets.UTF_8));
        var existing=tickets.findById(id);
        if(existing.isPresent()){
            var old=existing.get();
            if(!old.ownerId.equals(user.getId())||!old.accountId.equals(p.account())||!old.details.equals(json.writeValueAsString(details)))
                throw new ResponseStatusException(HttpStatus.CONFLICT,"This slip already has a different placement");
            return receipt(old);
        }
        for(var other:tickets.findAllByOwnerIdOrderByPlacedDayDesc(user.getId()))
            if(other.setId.equals(p.setId())&&!other.accountId.equals(p.account()))
                throw new ResponseStatusException(HttpStatus.CONFLICT,"Account already selected for this set");
        boolean allowed=false;
        for(var a:call("accounts?subject="+subject,null))if(p.account().toString().equals(a.path("id").asText()))allowed=true;
        if(!allowed)throw new ResponseStatusException(HttpStatus.FORBIDDEN,"No permission to record bets on that account");
        var t=new LinkedTicket();
        t.id=id;t.ownerId=user.getId();t.subject=subject.toString();t.accountId=p.account();t.setId=p.setId();t.slipNumber=p.index();
        t.placedDay=LocalDate.now(ZoneOffset.UTC);t.state="BET queued";t.details=json.writeValueAsString(details);
        t=tickets.saveAndFlush(t);
        settle(t,results(t.ownerId));
        return receipt(tickets.findById(id).orElseThrow());
    }
    private void post(LinkedTicket t,String kind,LocalDate day,List<String> amounts){
        var answer=call("post",Map.of("subject",t.subject,"ticket",t.id,"account",t.accountId,"kind",kind,"day",day,"amounts",amounts));
        if(!Set.of("ACCEPTED","ALREADY_APPLIED","MERGED").contains(answer.path("status").asText()))throw new IllegalStateException("Unconfirmed posting");
    }
    static String normalized(String name){return name.replace('_',' ').trim().toLowerCase(Locale.ROOT);}
    record Results(Map<String,String> feed,Map<String,String> manual){}
    private Results results(String owner)throws Exception{
        var feed=new HashMap<String,String>();var manual=new HashMap<String,String>();
        for(var f:fixtures.findAllByOwnerIdOrderByKickoffDesc(owner)){
            var outcome=json.readTree(f.snapshot).path("outcome");
            if(outcome.isTextual())feed.put(f.resultKey,outcome.textValue());
        }
        for(var row:records.findAllByClientIdStartingWithAndKindOrderByUpdatedAtAscIdAsc(owner+":","match-results")){
            json.readTree(row.getPayload()).fields().forEachRemaining(e->{if(e.getValue().isTextual())manual.put(e.getKey(),e.getValue().asText());});
        }
        return new Results(feed,manual);
    }
    static String outcome(Details d,Results results){
        boolean pending=false;
        for(var p:d.picks()){
            var pick=normalized(p.outcome());
            var actual=results.manual().get(p.key());
            if(actual==null&&Set.of("home win","draw","away win").contains(pick))actual=results.feed().get(p.key());
            if(actual==null||actual.isBlank()){pending=true;continue;}
            if(!normalized(actual).equals(pick))return "Lost";
        }
        return pending?"Pending":"Won";
    }
    private void settle(LinkedTicket t,Results results)throws Exception{
        var d=json.readValue(t.details,Details.class);
        String old=t.state;
        try{
            if(!t.debited){
                post(t,"BET",t.placedDay,d.stakes());
                t.debited=true;t.state="Pending";t=tickets.saveAndFlush(t);
            }
            String status=outcome(d,results);
            if(status.equals("Won")&&!t.credited){
                if(t.wonDay==null){t.wonDay=LocalDate.now(ZoneOffset.UTC);t.state="WIN queued";t=tickets.saveAndFlush(t);}
                post(t,"WIN",t.wonDay,List.of(d.payout()));t.credited=true;
            }
            t.state=t.wonDay!=null&&!status.equals("Won")?"Review correction":t.credited?"WIN recorded":status;
        }catch(ResponseStatusException|IllegalStateException ex){t.state=t.debited?"WIN queued":"BET queued";}
        if(!t.state.equals(old))tickets.saveAndFlush(t);
    }
    @Scheduled(fixedDelay=60000,initialDelay=10000)
    public synchronized void retry(){
        if(secret.length()<32)return;
        for(String owner:tickets.owners()){
            try{
                var results=results(owner);
                for(var t:tickets.findAllByOwnerIdOrderByPlacedDayDesc(owner))settle(t,results);
            }catch(Exception e){org.slf4j.LoggerFactory.getLogger(getClass()).warn("Ledger sync deferred: {}",e.getClass().getSimpleName());}
        }
    }
}
