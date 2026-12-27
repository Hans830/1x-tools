package com.hans.bet.api;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.nio.file.*;
import java.util.*;
import java.io.IOException;

@RestController
@RequestMapping("/api/ui-feedback")
public class FeedbackController {
    private final JdbcTemplate db;
    private final Path directory = Path.of(System.getenv().getOrDefault("REVIEW_DIR","./feedback-images"));
    private final int days = Math.max(0,Integer.parseInt(System.getenv().getOrDefault("REVIEW_IMAGE_DAYS","90")));
    record Actor(String id, String name, boolean admin) {}
    public record Note(UUID id,String page,String category,String priority,String message,String context,String image) {}
    private final AuthService auth;
    public FeedbackController(JdbcTemplate db,AuthService auth){
        this.db=db;
        this.auth=auth;
        db.execute("""
CREATE TABLE IF NOT EXISTS ui_feedback (
 id uuid PRIMARY KEY, author_id text NOT NULL, author_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), page text NOT NULL,
 category text NOT NULL, priority text NOT NULL, message text NOT NULL,
 context text NOT NULL, status text NOT NULL DEFAULT 'Open', image boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS ui_feedback_author ON ui_feedback(author_id, created_at DESC);
        """);
    }
    private Actor identify(HttpServletRequest request){
        var user=auth.requireAccount(request); return new Actor(user.getId(),user.getUsername(),"ADMIN".equals(user.getRole()));
    }

    private Actor actor(HttpServletRequest request) {
        Actor a=identify(request);
        if (!a.id.equals(request.getHeader("X-Review-Owner"))) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return a;
    }
    private static void check(boolean valid) {
        if (!valid) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Invalid feedback");
    }
    private Path file(UUID id){ return directory.resolve(id+".webp"); }
    private void removeAfterCommit(UUID id){
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
            public void afterCommit(){ remove(id); }
        });
    }
    private void remove(UUID id) {
        try { Files.deleteIfExists(file(id)); }
        catch(IOException e){ System.getLogger("feedback").log(System.Logger.Level.ERROR,"Could not remove review image "+id,e); }
    }
    // A catch-up sweep runs even if the server missed the previous expiry window.
    @org.springframework.scheduling.annotation.Scheduled(fixedDelay=3600000,initialDelay=60000)
    @Transactional
    public void expire(){
        if(days==0)return;
        for(UUID id:db.queryForList("UPDATE ui_feedback SET image=false WHERE image AND created_at<now()-? * interval '1 day' RETURNING id", UUID.class,days))
            removeAfterCommit(id);
    }
    @GetMapping
    public ResponseEntity<List<Map<String,Object>>> list(HttpServletRequest request,@RequestParam(defaultValue="0") int offset){
        Actor a=actor(request);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(db.queryForList("""
            SELECT id,author_name AS author,created_at AS created,page,category,priority,message,context,status,image
            FROM ui_feedback WHERE author_id=? OR ? ORDER BY created_at DESC,id LIMIT 50 OFFSET ?
            """,a.id,a.admin,Math.max(0,offset)));
    }
    @GetMapping("/{id}/image")
    public ResponseEntity<byte[]> image(HttpServletRequest request,@PathVariable UUID id) throws IOException {
        Actor a=actor(request);
        if(!Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM ui_feedback WHERE id=? AND image AND (author_id=? OR ?))",Boolean.class,id,a.id,a.admin)) || !Files.isRegularFile(file(id)))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header("X-Content-Type-Options","nosniff")
            .contentType(MediaType.valueOf("image/webp")).body(Files.readAllBytes(file(id)));
    }
    static byte[] decode(String value){
        check(value.length()<=900000);
        byte[] bytes;
        try { bytes=Base64.getDecoder().decode(value); }
        catch(IllegalArgumentException ex){throw new ResponseStatusException(HttpStatus.BAD_REQUEST);}
        var b=java.nio.ByteBuffer.wrap(bytes).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        check(bytes.length>=30 && b.getInt(0)==0x46464952 && b.getInt(8)==0x50424557 && b.getInt(4)==bytes.length-8);
        // Browser encoders may prepend VP8X and a colour profile to the opaque VP8 frame.
        int p=12;
        if(b.getInt(p)==0x58385056){
            check(b.getInt(p+4)==10 && (bytes[p+8]&~32)==0);
            p+=18;
            if(p+8<=bytes.length && b.getInt(p)==0x50434349){
                int length=b.getInt(p+4);
                check(length>0 && length<=65536);
                p+=8+length+(length&1);
            }
        }
        check(p+18<=bytes.length && b.getInt(p)==0x20385056);
        int size=b.getInt(p+4);
        check(size>=10 && size<=bytes.length && p+8+size+(size&1)==bytes.length &&
            (bytes[p+11]&255)==157 && bytes[p+12]==1 && bytes[p+13]==42);
        int w=b.getShort(p+14)&16383,h=b.getShort(p+16)&16383;
        check(w>0 && h>0 && Math.max(w,h)<=1920 && Math.min(w,h)<=1080);
        if(p>12)check((b.getInt(24)&0xffffff)+1==w && (b.getInt(27)&0xffffff)+1==h);
        return bytes;
    }
    @PostMapping @Transactional(rollbackFor=Exception.class)
    public boolean submit(HttpServletRequest request,@RequestBody Note n) throws IOException {
        Actor a=actor(request);
        check(n.id!=null && n.message!=null && !n.message.isBlank() && n.message.length()<=4000 &&
            n.page!=null && n.page.length()<=100 && n.context!=null && n.context.length()<=6000 &&
            n.category!=null && Set.of("Visual","Bug","Missing feature","Usability","Performance","Suggestion").contains(n.category) &&
            n.priority!=null && Set.of("Low","Medium","High","Critical").contains(n.priority));
        boolean image=n.image!=null&&!n.image.isEmpty();
        // One active submission per author. Retries reuse their client-generated ID.
        db.queryForList("SELECT pg_advisory_xact_lock(hashtext(?))",a.id);
        var existing=db.queryForList("SELECT author_id FROM ui_feedback WHERE id=?",String.class,n.id);
        if(!existing.isEmpty()){check(existing.getFirst().equals(a.id));return true;}
        if(db.queryForObject("SELECT count(*) FROM ui_feedback WHERE author_id=? AND created_at>now()-interval '1 hour'",Integer.class,a.id)>=60)
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        db.update("INSERT INTO ui_feedback(id,author_id,author_name,page,category,priority,message,context,image) VALUES(?,?,?,?,?,?,?,?,?)",
            n.id,a.id,a.name,n.page,n.category,n.priority,n.message,n.context,image);
        if(image){
            byte[] data=decode(n.image);
            Files.createDirectories(directory);
            Files.createFile(file(n.id));
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
                public void afterCompletion(int status){if(status==STATUS_ROLLED_BACK)remove(n.id);}
            });
            Files.write(file(n.id),data);
        }
        return true;
    }
    @PostMapping("/{id}/status")
    public boolean update(HttpServletRequest request,@PathVariable UUID id,@RequestBody Map<String,String> input){
        if(!actor(request).admin)throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        String status=input.get("status");
        check(status!=null && Set.of("Open","Under review","In development","Implemented","Rejected").contains(status));
        if(db.update("UPDATE ui_feedback SET status=? WHERE id=? AND status=?",status,id,input.get("previous"))!=1)
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        return true;
    }
    @DeleteMapping("/{id}") @Transactional
    public boolean delete(HttpServletRequest request,@PathVariable UUID id){
        Actor a=actor(request);
        if(db.update("DELETE FROM ui_feedback WHERE id=? AND (author_id=? OR ?)",id,a.id,a.admin)==1)removeAfterCommit(id);
        else throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return true;
    }
}
