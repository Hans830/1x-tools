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
                      SelectionRepository selections,TicketRepository tickets,FixtureRepository fixtures,SyncRecordRepository records){
        this.selections=selections;this.secret=secret;this.json=json;this.auth=auth;this.tickets=tickets;this.fixtures=fixtures;this.records=records;
    }
    public record Flow(BigDecimal stake,BigDecimal odds){}
    public record Pick(String key,String outcome){}
    public record Placement(String setId,int index,UUID account,List<Flow> flows,BigDecimal bonus,List<Pick> picks){}
    public record Receipt(UUID id,String setId,int index,UUID account,String state,String stake,String payout,LocalDate day,int flows,Long order,Integer flow,Long version){}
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
    JsonNode call(String path,Object body){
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
    private final SelectionRepository selections;
    private List<UUID> selected(String owner){
        return selections.findById(owner).filter(s->!s.accounts.isBlank())
            .map(s->Arrays.stream(s.accounts.split(",")).map(UUID::fromString).toList()).orElse(List.of());
    }
    private JsonNode eligible(UserAccountEntity user){
        return call("accounts?subject="+UUID.fromString(user.getAuthSubject()),null);
    }
    @GetMapping("/accounts")
    public Object accounts(HttpServletRequest request){
        var user=auth.requireAccount(request);
        if(secret.length()<32)return Map.of("enabled",false,"accounts",List.of(),"selected",List.of());
        return Map.of("enabled",true,"accounts",eligible(user),"selected",selected(user.getId()));
    }
    @PostMapping("/accounts")
    public synchronized Set<UUID> choose(@RequestBody Set<UUID> ids,HttpServletRequest request){
        var user=auth.requireAccount(request);
        Set<UUID> allowed=new HashSet<>();
        eligible(user).forEach(a->allowed.add(UUID.fromString(a.path("id").asText())));
        require(allowed.containsAll(ids));
        var selection=new BettingSelection();
        selection.owner=user.getId();
        selection.accounts=String.join(",",ids.stream().map(UUID::toString).toList());
        selections.saveAndFlush(selection);
        return ids;
    }
    private Receipt receipt(LinkedTicket t)throws Exception{
        var d=json.readValue(t.details,Details.class);
        return new Receipt(t.id,t.setId,t.slipNumber,t.accountId,t.state,
            d.stakes().stream().map(BigDecimal::new).reduce(BigDecimal.ZERO,BigDecimal::add).toPlainString(),d.payout(),
            t.placedDay,d.stakes().size(),t.placedOrder,t.flowNumber,t.version);
    }
    @GetMapping("/tickets")
    public synchronized List<Receipt> history(HttpServletRequest request)throws Exception{
        var out=new ArrayList<Receipt>();
        for(var t:tickets.findAllByOwnerIdOrderByPlacedDayDesc(auth.requireAccount(request).getId()))out.add(receipt(t));
        return out;
    }
    public record Capture(String setId,int index,List<Flow> flows,BigDecimal bonus,List<Pick> picks,boolean split,List<Long> times){}
    static long placementOrder(long millis,int sequence){return millis*1000L+sequence;}
    @PostMapping("/placements")
    public synchronized List<Receipt> capture(@RequestBody Capture p,HttpServletRequest request)throws Exception{
        var user=auth.requireAccount(request);
        var subject=UUID.fromString(user.getAuthSubject());
        require(secret.length()>=32);
        calculate(new Placement(p.setId(),p.index(),subject,p.flows(),p.bonus(),p.picks()));
        require((p.split()||p.flows().size()==1)&&p.times()!=null&&p.times().size()==p.flows().size());
        var previous=tickets.findAllByOwnerIdOrderByPlacedDayDesc(user.getId()).stream()
            .filter(t->t.setId.equals(p.setId())&&t.slipNumber==p.index()).toList();
        if(!previous.isEmpty()){
            // A repeated click or another device must never create a second stake.
            if(previous.size()!=p.flows().size())throw new ResponseStatusException(HttpStatus.CONFLICT);
            return history(request);
        }
        long now=System.currentTimeMillis();
        var rows=new ArrayList<LinkedTicket>();
        for(int i=0;i<p.flows().size();i++){
            var f=p.flows().get(i);
            var d=calculate(new Placement(p.setId(),p.index(),subject,List.of(f),p.bonus(),p.picks()));
            var t=new LinkedTicket();
            t.id=UUID.nameUUIDFromBytes(json.writeValueAsBytes(List.of(subject,p.setId(),p.index(),i)));
            t.ownerId=user.getId();t.subject=subject.toString();t.setId=p.setId();t.slipNumber=p.index();
            t.flowNumber=p.split()?i+1:0;
            long time=p.times().get(i)==null?0:p.times().get(i);
            if(time==0)time=now;
            require(time>=946684800000L&&time<=now+300000);
            time=Math.min(time,now);
            t.placedOrder=placementOrder(time,i);
            t.placedDay=Instant.ofEpochMilli(time).atZone(ZoneOffset.UTC).toLocalDate();
            t.rate=f.odds().multiply(p.bonus()).toPlainString();
            t.state="Unassigned";t.details=json.writeValueAsString(d);
            rows.add(t);
        }
        tickets.saveAllAndFlush(rows);
        return history(request);
    }
    public record Assignment(UUID account,Map<UUID,Long> versions){}
    @PostMapping("/assign")
    public synchronized List<Receipt> assign(@RequestBody Assignment input,HttpServletRequest request)throws Exception{
        var user=auth.requireAccount(request);
        require(input.account()!=null&&selected(user.getId()).contains(input.account())&&input.versions()!=null
            &&!input.versions().isEmpty()&&input.versions().size()<=1000);
        boolean allowed=false;
        for(var a:eligible(user))if(input.account().toString().equals(a.path("id").asText()))allowed=true;
        if(!allowed)throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        var rows=tickets.findAllById(input.versions().keySet());
        require(rows.size()==input.versions().size());
        for(var t:rows){
            require(user.getId().equals(t.ownerId)&&t.placedOrder!=null);
            if(t.accountId!=null||!t.version.equals(input.versions().get(t.id)))throw new ResponseStatusException(HttpStatus.CONFLICT);
            t.accountId=input.account();t.state="BET queued";
        }
        tickets.saveAllAndFlush(rows);
        return history(request);
    }
    public record Amendment(UUID id,Long version,BigDecimal amount){}
    @PostMapping("/amend")
    public synchronized List<Receipt> amend(@RequestBody Amendment input,HttpServletRequest request)throws Exception{
        var user=auth.requireAccount(request);
        var t=tickets.findById(input.id()).orElseThrow();
        require(user.getId().equals(t.ownerId)&&t.rate!=null&&number(input.amount())&&input.amount().stripTrailingZeros().scale()<=2);
        if(!t.version.equals(input.version())||t.state.contains("queued")||t.state.contains("Review"))throw new ResponseStatusException(HttpStatus.CONFLICT);
        if(t.accountId!=null){
            boolean allowed=false;
            for(var a:eligible(user))if(t.accountId.toString().equals(a.path("id").asText())&&a.path("canEdit").asBoolean())allowed=true;
            if(!allowed)throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        var pay=input.amount().multiply(new BigDecimal(t.rate));
        require(number(pay));
        var d=json.readValue(t.details,Details.class);
        t.details=json.writeValueAsString(new Details(List.of(input.amount().setScale(2).toPlainString()),
            pay.setScale(2,RoundingMode.HALF_UP).toPlainString(),d.picks()));
        if(t.debited){
            t.correction=t.correction==null?1:t.correction+1;
            t.adjusting=true;t.state="Edit queued";
        }
        tickets.saveAndFlush(t);
        return history(request);
    }
    private void post(LinkedTicket t,String kind,LocalDate day,List<String> amounts){
        var answer=call("post",Map.of("subject",t.subject,"ticket",t.id,"account",t.accountId,"kind",kind,"day",day,"amounts",amounts,"order",t.placedOrder==null?0L:t.placedOrder,"revision",Boolean.TRUE.equals(t.adjusting)?t.correction:0));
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
        if(t.accountId==null)return;
        String old=t.state;
        if(Boolean.TRUE.equals(t.adjusting)){
            try{
                post(t,"BET",t.placedDay,d.stakes());
                if(t.credited)post(t,"WIN",t.wonDay,List.of(d.payout()));
            }catch(ResponseStatusException|IllegalStateException unavailable){return;}
            t.adjusting=false;
        }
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
    @Scheduled(fixedDelay=15000,initialDelay=10000)
    public synchronized void retry(){
        if(secret.length()<32)return;
        for(String owner:tickets.owners()){
            try{
                var results=results(owner);
                var rows=tickets.findAllByOwnerIdOrderByPlacedDayDesc(owner);
                rows.sort(Comparator.comparingLong(t->t.placedOrder==null?0:t.placedOrder));
                for(var t:rows)if(t.accountId!=null)settle(t,results);
                publishFacts(owner,rows,results);
            }catch(Exception e){org.slf4j.LoggerFactory.getLogger(getClass()).warn("Ledger sync deferred: {}",e.getClass().getSimpleName());}
        }
    }
    // Publish only after financial processing. A missing statistics service must
    // never turn a successful debit or credit into a failed placement.
    private final Map<UUID,String> sentFacts=new HashMap<>();
    void publishFacts(String owner,List<LinkedTicket> rows,Results results)throws Exception{
        var games=new HashMap<String,JsonNode>();
        for(var f:fixtures.findAllByOwnerIdOrderByKickoffDesc(owner))games.put(f.resultKey,json.readTree(f.snapshot));
        int sent=0;
        for(var t:rows){
            if(t.accountId==null||!t.debited||Boolean.TRUE.equals(t.adjusting))continue;
            var d=json.readValue(t.details,Details.class);
            var info=json.createObjectNode();
            info.put("set",t.setId).put("slip",t.slipNumber).put("flow",t.flowNumber==null?0:t.flowNumber)
                .put("state",t.state).put("multiplier",t.rate).put("payout",d.payout());
            var events=info.putArray("events");
            for(var p:d.picks()){
                var event=events.addObject().put("key",p.key()).put("pick",p.outcome())
                    .put("manual",results.manual().containsKey(p.key()))
                    .put("result",results.manual().getOrDefault(p.key(),results.feed().get(p.key())));
                if(games.containsKey(p.key()))event.set("match",games.get(p.key()));
            }
            info.put("credited",t.credited).put("stakes",d.stakes().size());
            String data=json.writeValueAsString(info);
            String stamp=UUID.nameUUIDFromBytes(data.getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();
            if(data.length()>200000){
                data=json.createObjectNode().put("unavailable","Ticket detail exceeds the sync limit").toString();
                stamp="oversized";
            }
            if(stamp.equals(sentFacts.get(t.id)))continue;
            var answer=call("facts",Map.of("subject",t.subject,"ticket",t.id,"account",t.accountId,
                "stakes",d.stakes().size(),"won",t.credited,"details",data));
            if(answer.path("matched").asInt()==d.stakes().size()+(t.credited?1:0))sentFacts.put(t.id,stamp);
            if(++sent>=25)break;
        }
    }
}
