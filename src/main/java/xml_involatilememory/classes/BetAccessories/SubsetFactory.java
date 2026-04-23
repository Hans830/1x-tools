package xml_involatilememory.classes.BetAccessories;

import java.util.*;

public class SubsetFactory {


    /**
     * Creates all subsets of the given size from the input collection.
     *
     * Rules:
     * - input must not contain duplicates
     * - order inside each subset follows the input order
     * - order of produced subsets also follows the input order
     *
     * Example:
     * input: [A, B, C], size = 2
     * output: [[A, B], [A, C], [B, C]]
     */
    public static <T> List<List<T>> orderedSubsetsOfSize(Collection<T> input, int subsetSize) {
        Objects.requireNonNull(input, "input must not be null");

        if (subsetSize < 0) {
            throw new IllegalArgumentException("subsetSize must be >= 0");
        }

        List<T> elements = new ArrayList<>(input);

        ensureNoDuplicates(elements);

        if (subsetSize > elements.size()) {
            throw new IllegalArgumentException(
                    "subsetSize (" + subsetSize + ") is greater than input size (" + elements.size() + ")"
            );
        }

        List<List<T>> result = new ArrayList<>();
        buildSubsets(elements, subsetSize, 0, new ArrayList<>(), result);
        return result;
    }

    private static <T> void ensureNoDuplicates(List<T> elements) {
        Set<T> seen = new HashSet<>();
        for (T element : elements) {
            if (!seen.add(element)) {
                throw new IllegalArgumentException("Input contains duplicate element: " + element);
            }
        }
    }

    private static <T> void buildSubsets(
            List<T> elements,
            int subsetSize,
            int startIndex,
            List<T> current,
            List<List<T>> result
    ) {
        if (current.size() == subsetSize) {
            result.add(new ArrayList<>(current));
            return;
        }

        int remainingNeeded = subsetSize - current.size();

        for (int i = startIndex; i <= elements.size() - remainingNeeded; i++) {
            current.add(elements.get(i));
            buildSubsets(elements, subsetSize, i + 1, current, result);
            current.removeLast();
        }
    }
}
