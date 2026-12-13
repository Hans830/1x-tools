package xml_involatilememory.classes.BetAccessories;

import java.math.BigInteger;
import java.util.*;
import java.util.function.Supplier;

public class SubsetFactory {

    /**
     * Creates a supplier that returns the ordered subsets of the given size.
     * Each call returns a new LinkedHashSet, or null when no subsets remain.
     */
    public static <T> Supplier<LinkedHashSet<T>> orderedSubsetsOfSize(
            Collection<T> input,
            int subsetSize
    ) {
        Objects.requireNonNull(input, "input must not be null");

        if (subsetSize < 0) {
            throw new IllegalArgumentException("subsetSize must be >= 0");
        }

        List<T> elements = new ArrayList<>(input);
        ensureNoDuplicates(elements);

        if (subsetSize > elements.size()) {
            throw new IllegalArgumentException(
                    "subsetSize (" + subsetSize
                            + ") is greater than input size (" + elements.size() + ")"
            );
        }

        int[] indices = new int[subsetSize];
        for (int i = 0; i < subsetSize; i++) {
            indices[i] = i;
        }

        return new Supplier<>() {
            private boolean exhausted;
            private final int setSize = input.size();
            private final int subSetSize = subsetSize;

            @Override
            public LinkedHashSet<T> get() {
                if (exhausted) {
                    return null;
                }

                LinkedHashSet<T> subset = new LinkedHashSet<>();
                for (int index : indices) {
                    subset.add(elements.get(index));
                }

                advance();
                return subset;
            }


            private void advance() {
                if (subsetSize == 0) {
                    exhausted = true;
                    return;
                }

                int i = subsetSize - 1;

                while (i >= 0 && indices[i] == elements.size() - subsetSize + i) {
                    i--;
                }

                if (i < 0) {
                    exhausted = true;
                    return;
                }

                indices[i]++;

                for (int j = i + 1; j < subsetSize; j++) {
                    indices[j] = indices[j - 1] + 1;
                }
            }
        };
    }


    private static <T> void ensureNoDuplicates(List<T> elements) {
        Set<T> seen = new HashSet<>();

        for (T element : elements) {
            if (!seen.add(element)) {
                throw new IllegalArgumentException(
                        "Input contains duplicate element: " + element
                );
            }
        }
    }
}