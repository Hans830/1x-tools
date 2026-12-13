package xml_involatilememory.classes.BetAccessories;

import java.util.*;
import java.util.function.Function;

public class BestMatchFinder<Key, Obj> {

    private final Comparator<Key> comparator;
    private final Function<Obj, Key> keyFinder;

    public BestMatchFinder(Comparator<Key> comparator, Function<Obj, Key> keyFinder) {
        this.comparator = Objects.requireNonNull(comparator, "comparator must not be null");
        this.keyFinder = Objects.requireNonNull(keyFinder, "keyFinder must not be null");
    }


    /**
     * Finds the element whose key is minimal according to the comparator.
     */
    public Obj findBest(Collection<Obj> elements) {
        if (elements == null || elements.isEmpty()) {
            throw new IllegalArgumentException("elements must not be null or empty");
        }

        List<Obj> listOfElements=new ArrayList<>(elements);
        Obj best = listOfElements.getFirst();
        Key bestKey = keyFinder.apply(best);

        for (int i = 1; i < listOfElements.size(); i++) {
            Obj current = listOfElements.get(i);
            Key currentKey = keyFinder.apply(current);

            if (comparator.compare(currentKey, bestKey) < 0) {
                best = current;
                bestKey = currentKey;
            }
        }

        return best;
    }

}
