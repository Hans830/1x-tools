package com.hans.bet.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hans.bet.storage.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import java.util.*;

@RestController
@RequestMapping("/api/formulas")
public class FormulaController {
    private final FormulaRepository repo;
    private final AuthService auth;
    private final ObjectMapper json;
    public FormulaController(FormulaRepository repo,AuthService auth,ObjectMapper json){
        this.repo=repo;
        this.auth=auth;
        this.json=json;
    }
    public record Formula(UUID id,String name,int version,String direction,String expression){}
    public record Library(String owner,Long revision,List<Formula> items){}
    @GetMapping
    public Library read(HttpServletRequest request)throws Exception{
        String owner=auth.requireAccount(request).getId();
        var row=repo.findById(owner).orElse(null);
        return row==null?new Library(owner,null,List.of()):
            new Library(owner,row.revision,Arrays.asList(json.readValue(row.contents,Formula[].class)));
    }
    @PostMapping
    @org.springframework.transaction.annotation.Transactional
    public Library write(HttpServletRequest request,@RequestBody Library input)throws Exception{
        String owner=auth.requireAccount(request).getId();
        if(!owner.equals(input.owner()))throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        var row=repo.findById(owner).orElseGet(FormulaLibrary::new);
        if(!Objects.equals(input.revision(),row.revision))throw new ResponseStatusException(HttpStatus.CONFLICT);
        Set<UUID> ids=new HashSet<>();
        if(input.items()==null||input.items().size()>1000)throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        for(var f:input.items()){
            if(f==null||f.id()==null||!ids.add(f.id())||f.version()!=1||f.name()==null||f.name().isBlank()
                ||f.name().length()>100||!("max".equals(f.direction())||"min".equals(f.direction()))
                ||f.expression()==null||f.expression().isBlank()||f.expression().length()>65536)
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        row.ownerId=owner;
        row.contents=json.writeValueAsString(input.items());
        if(row.contents.length()>2000000)throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        return new Library(owner,repo.saveAndFlush(row).revision,input.items());
    }
}
