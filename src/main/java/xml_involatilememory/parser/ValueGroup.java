package xml_involatilememory.parser;

/**
 * One parsed pair-like assignment. Either side may be absent, in which case a default
 * should be applied by the caller/domain model.
 */
public final class ValueGroup {
    public static final double DEFAULT_MULTIPLIER = -1.0;
    public static final double DEFAULT_STAKE = 0.0;

    private final Double multiplier;
    private final Double stake;

    public ValueGroup(Double multiplier, Double stake) {
        this.multiplier = multiplier;
        this.stake = stake;
    }

    public Double getMultiplier() {
        return multiplier;
    }

    public Double getStake() {
        return stake;
    }

    public double multiplierOrDefault() {
        return multiplier != null ? multiplier : DEFAULT_MULTIPLIER;
    }

    public double stakeOrDefault() {
        return stake != null ? stake : DEFAULT_STAKE;
    }

    @Override
    public String toString() {
        return "ValueGroup{" +
                "multiplier=" + multiplier +
                ", stake=" + stake +
                '}';
    }
}
