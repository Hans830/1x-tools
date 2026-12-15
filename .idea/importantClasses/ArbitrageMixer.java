package xml_involatilememory.classes.importantClasses;

import java.util.*;
import java.util.stream.Collectors;


/**
 * Receives a bunch of events and mixes them up creating BetSlips using arbitrage
 */
public class ArbitrageMixer {

    public static List<BetSlip> createArbitrageSlips(Set<Set<EventInformation>> setsOfEventsFromDifMatches){
        Null.checkNull(setsOfEventsFromDifMatches);
        //check that all the events in one set belong to the same match
        //and that all the events in one set are mutually exclusive
        setsOfEventsFromDifMatches.stream().
                map(set->set.stream().toList()).
                forEach(list-> {
                    Match controlMatch = list.getFirst().getMatch();
                    //either the set has an event from a different match or some events are not mutually exclusive in a set
                    if (list.stream().anyMatch(eI -> eI.getMatch() != controlMatch)) {
                        throw new IllegalArgumentException("All events in a set should be attached to the same match");
                    }
                    if (!MatchEvent.areMutuallyExclusive(list.stream().map(EventInformation::getEvent).collect(Collectors.toSet()))) {
                        throw new IllegalArgumentException("All events in a set of events should be mutually exclusive");
                    }
                });

        Set<List<EventInformation>> seTtable = cross(setsOfEventsFromDifMatches);

        return seTtable.stream().map(row-> {
            LinkedHashSet<EventInformation> eISet= new LinkedHashSet<>(row);
            if(eISet.size()!=row.size()){
                throw new IllegalStateException("A row on the table of Events has duplicates");
            }
            return new BetSlip(eISet);
        }).collect(Collectors.toList());

    }

    /**
     * Creates arbitrage slips from the list of _matches it gets
     *
     * @return list of BetSlips
     */
    public static List<BetSlip> createArbitrageSlips(List<? extends Match> matches, Set<MatchEvent> eventsFromEachMatch) {
        Null.checkNull(matches, eventsFromEachMatch);
        Set<Set<EventInformation>> setsOfEventsFromMatches = matches.stream().
                map(match -> {
                            try {
                                return match.getInfoAllEvents(eventsFromEachMatch);
                            } catch (Exception e) {
                                throw new RuntimeException(e);
                            }
                        }
                ).collect(Collectors.toSet());
        return createArbitrageSlips(setsOfEventsFromMatches);
    }



    public interface StakeSetter<T>{
        void setStake(T stakeable, double Stake);
    }

    public interface MultiplierGetter<T>{
        double getMultiplier(T stakeable);
    }


    public static <Stakeable> void setBetSlipStakesBasedOnTotalPayout(double payOut, List<Stakeable> stakeables, MultiplierGetter<Stakeable> multiplierGetter, StakeSetter<Stakeable> stakeSetter) {
        Null.checkNull();
        if(payOut<=0){
            throw new IllegalArgumentException("payout is less <= 0 payout: "+payOut);
        }
        for (Stakeable stakeable : stakeables) {
            stakeSetter.setStake(stakeable, payOut/multiplierGetter.getMultiplier(stakeable));
        }
    }

    public static <Stakeable> void setBetSlipStakesBasedOnTotalStake(double totalAmount, List<Stakeable> stakeables, MultiplierGetter<Stakeable> multiplierGetter, StakeSetter<Stakeable> stakeSetter) {
        if(totalAmount<=0){
            throw new IllegalArgumentException("total Amount: "+totalAmount+" is <= 0");
        }
        double payOut = totalAmount * (1.0 + calculateGain(stakeables.stream().map(multiplierGetter::getMultiplier).toList()));
        setBetSlipStakesBasedOnTotalPayout(payOut,stakeables,multiplierGetter, stakeSetter);
    }

    public static double getGain(List<BetSlip> betSlips) {
        Null.checkNull(betSlips);
        List<Double> multipliers = new ArrayList<>();
        for (BetSlip betSlip : betSlips) {
            multipliers.add(betSlip.getMultiplier());
        }
        return calculateGain(multipliers);
    }

    public static double calculateGain(List<Double> multipliers) {
        Null.checkNull(multipliers);

        double inverseSum = multipliers.stream()
                .mapToDouble(multiplier -> {
                    if (multiplier <= 1) throw new IllegalArgumentException("multipliers must be > 1");
                    return 1.0 / multiplier;
                })
                .sum();


        return ((1 - inverseSum) / inverseSum);
    }


    public static <Obj, Key, ColumnKey> void Summarize(List<List<Optional<Obj>>> table,
                                 Map<ColumnKey, Set<Key>> possibleKeys,
                                 KeySmith<Obj, Key> recordKeySmith,
                                 KeySmith<Obj, ColumnKey> columnKeySmith,
                                 NavigableSet<ColumnKey> columns) {

    }

    public static <Obj, Key, ColumnKey> void groupTableByColumns(List<List<Optional<Obj>>> table,
                                                                 Map<ColumnKey,TreeSet<Key>> mapPossibleKeys,
                                                                 KeySmith<Obj, Key> recordKeySmith,
                                                                 KeySmith<Obj, ColumnKey> columnKeySmith,
                                                                 NavigableSet<ColumnKey> columns) {
        Null.checkNull(table, mapPossibleKeys, recordKeySmith, columnKeySmith, columns);
        groupPartOfTableByColumns(table, new ArrayList<>(table), mapPossibleKeys, recordKeySmith, columnKeySmith, columns);
    }

    public static <Obj, Key, ColumnKey> void groupTableByColumns(List<List<Optional<Obj>>> table,
                                                                    TreeSet<Key> possibleKeys,
                                                                    KeySmith<Obj, Key> recordKeySmith,
                                                                    KeySmith<Obj, ColumnKey> columnKeySmith,
                                                                    NavigableSet<ColumnKey> columns) {
        Null.checkNull(table, possibleKeys, recordKeySmith, columnKeySmith, columns);
        groupPartOfTableByColumns(table, new ArrayList<>(table), possibleKeys, recordKeySmith, columnKeySmith, columns);
    }

    private static <Obj, Key, ColumnKey> boolean groupPartOfTableByColumns(List<List<Optional<Obj>>> table,
                                                                           List<List<Optional<Obj>>> observedRows,
                                                                           TreeSet<Key> possibleKeys,
                                                                           KeySmith<Obj, Key> recordKeySmith,
                                                                           KeySmith<Obj, ColumnKey> columnKeySmith,
                                                                           NavigableSet<ColumnKey> remainingColumns) {
        Null.checkNull(table,observedRows,recordKeySmith,columnKeySmith,remainingColumns);
        Map<ColumnKey,TreeSet<Key>> setOfPossibleKeys=new LinkedHashMap<>();
        for(ColumnKey columnKey:remainingColumns){
            setOfPossibleKeys.put(columnKey,possibleKeys);
        }

        return groupPartOfTableByColumns(table,observedRows,setOfPossibleKeys,recordKeySmith,columnKeySmith,remainingColumns);
    }

    private static <Obj, Key, ColumnKey> boolean groupPartOfTableByColumns(List<List<Optional<Obj>>> table,
                                                                           List<List<Optional<Obj>>> observedRows,
                                                                           Map<ColumnKey, TreeSet<Key>> setOfPossibleKeys,
                                                                           KeySmith<Obj, Key> recordKeySmith,
                                                                           KeySmith<Obj, ColumnKey> columnKeySmith,
                                                                           NavigableSet<ColumnKey> remainingColumns) {
        Null.checkNull(table,observedRows,recordKeySmith,columnKeySmith,remainingColumns);
        if(table.isEmpty() || observedRows.isEmpty()){
            return true;
        }
        ColumnKey groupBy=remainingColumns.removeFirst();
        Set<Key> currentColPossibleKeys=setOfPossibleKeys.get(groupBy);
        if (remainingColumns.isEmpty()) {
            return groupPartOfTableByColumn(table, observedRows, currentColPossibleKeys, recordKeySmith, columnKeySmith, groupBy);
        }
        //making sure the checkout column doesn't have invalid keys
        if (table.stream().
                /*get all keys of records int groupBy column*/
                        map(row -> getRecord(row, groupBy, columnKeySmith).map(recordKeySmith::extractKey))
                .anyMatch(record -> !(record.isEmpty() || currentColPossibleKeys.contains(record.get())))) {
            throw new IllegalArgumentException("There is an invalid key on Column " + groupBy);
        }
        //creating the group rows to be grouped
        List<List<List<Optional<Obj>>>> groupedRows = new ArrayList<>();
//        List<List<Optional<Obj>>> dontCareRows = new ArrayList<>();
//        groupedRows.add(dontCareRows);
        for(Key key: currentColPossibleKeys) {
            groupedRows.add(
                    observedRows.stream().
                            /*get the record having the corresponding column key*/
                                    filter(row -> getRecord(row, groupBy, columnKeySmith).
                                    /*Map the record to a boolean which is empty if the record is empty*/
                                            map(recordValue -> Objects.equals(recordKeySmith.extractKey(recordValue), key)).
                                    /*if the record is empty add it to the list of don't care records*/
                                            orElseGet(() -> {
//                                    dontCareRows.add(row);
                                        return false;
                                    })).collect(Collectors.toList()));
        }

        final boolean[] output = {true};
        for(List<List<Optional<Obj>>> currentObservedRows:groupedRows){
            observedRows.removeAll(currentObservedRows);
            if (!groupPartOfTableByColumns(table, currentObservedRows, new HashMap<>(setOfPossibleKeys), recordKeySmith, columnKeySmith, new TreeSet<>(remainingColumns))) {
                output[0] = false;
            }
            observedRows.addAll(currentObservedRows);
        }
        return output[0] && groupPartOfTableByColumn(table, observedRows, currentColPossibleKeys, recordKeySmith, columnKeySmith, groupBy);
    }

    //Assumption every other column in that range has the same elements
    private static <Obj, Key, ColumnKey> boolean groupPartOfTableByColumn(List<List<Optional<Obj>>> table,
                                                                          List<List<Optional<Obj>>> observedRows,
                                                                          Set<Key> possibleKeys,
                                                                          KeySmith<Obj, Key> recordKeySmith,
                                                                          KeySmith<Obj, ColumnKey> columnKeySmith,
                                                                          ColumnKey groupBy) {
        Null.checkNull(table, observedRows, columnKeySmith, possibleKeys, groupBy);
        if(table.isEmpty()){
            return true;
        }
        //Checking that each row has the same length

        int tableWidth = table.getFirst().size();
        if (tableWidth != observedRows.getFirst().size() /*table rows not of the same length as observed rows*/ ||
                observedRows.stream().anyMatch(row -> row.size() != tableWidth) ||
                table.stream().anyMatch(row -> row.size() != tableWidth)) {
            throw new IllegalArgumentException("Some rows don't have width " + tableWidth);
        }

        Optional<Key> optRecordKey;
        Optional<Obj> groupingRecord;
        Set<Key> observedKeys = new LinkedHashSet<>();
        //reducing duplicates int that particular column
        for (List<Optional<Obj>> row : new ArrayList<>(observedRows)) {

            groupingRecord = getRecord(row, groupBy, columnKeySmith);
            optRecordKey = groupingRecord.map(recordKeySmith::extractKey);

            if (optRecordKey.isEmpty()) {
                table.removeAll(observedRows);
                observedRows.clear();
                table.add(row);
                observedRows.add(row);
                return true;
            }
            if (observedKeys.contains(optRecordKey.get())) {
                observedRows.remove(row);
                table.remove(row);
            } else {
                observedKeys.add(optRecordKey.get());
            }
        }
        if (observedRows.size() > possibleKeys.size() || observedKeys.size() > possibleKeys.size()) {//if there are more keys for that particula group than there are possible keys
            throw new IllegalStateException("There are more keys in the range than there are possible keys");
        }


        if (observedRows.size() == possibleKeys.size()) {

            if (observedKeys.size() != observedRows.size() || possibleKeys.stream().anyMatch(key -> !observedKeys.contains(key))) {
                throw new IllegalStateException("There is a duplicate");
            }
            observedRows.forEach(table::remove);

            List<Optional<Obj>> row = observedRows.getFirst();
            observedRows.clear();
            int record = row.indexOf(getRecord(row, groupBy, columnKeySmith));
            row.set(record, Optional.empty());
            table.add(row);
            observedRows.add(row);
            return true;
        }
        return false;
    }

    private static <Obj, columnKey> Optional<Obj> getRecord(List<Optional<Obj>> row, columnKey columnKey, KeySmith<Obj, columnKey> columnKeySmith) {
        Optional<Optional<Obj>> output = row.stream().
                filter(record -> record.isPresent() && Objects.equals(columnKeySmith.extractKey(record.get()), columnKey)).
                findFirst();
        return output.orElseGet(Optional::empty);
    }

    public interface KeySmith<Obj, Key> {

        Key extractKey(Obj obj);

    }


    public static <T> Set<List<T>> cross(Collection<? extends Set<T>> sets) {
        Null.checkNull(sets);
        if (sets.isEmpty()) {
            throw new IllegalArgumentException("sets must not be empty");
        }

        Set<List<T>> result = Set.of(new ArrayList<>());

        for (Set<T> current : sets) {
            Null.checkNull(current);
            result = result.stream()
                    .flatMap(prefixList -> current.stream().map(item -> {
                        List<T> next = new ArrayList<>(prefixList);
                        next.add(item);
                        return next;
                    }))
                    .collect(Collectors.toSet());
        }

        return result;
    }

}
