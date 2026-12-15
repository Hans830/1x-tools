package xml_involatilememory.classes.importantClasses;

import java.util.Arrays;
import java.util.Collection;
import java.util.stream.Collectors;

public class Null {

    public static void areEmpty(Collection<?>... collections){
        checkNull1(collections);
        for(Collection<?> c:collections){
            checkNull1(c);
            if(c.isEmpty()){
                throw new IllegalArgumentException(c+" is empty");
            }
        }
    }

        @SafeVarargs
    public static  <T> void checkNull(T... objects){
        checkNull(Arrays.stream(objects).collect(Collectors.toList()));
    }

    public static  <T> void checkNull(Collection<T> objects){
        checkNull1(objects);
        for(Object t:objects){
            checkNull1(t);
            if(t instanceof Collection<?> collection){
                checkNull(collection);
            }
        }
    }

    public static  <T> void checkNull1(T object){
        if(object==null){
            throw new NullPointerException(object+"");
        }
    }




}
