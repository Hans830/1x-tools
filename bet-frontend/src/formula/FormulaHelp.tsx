import type { JSX } from 'react';

const examples = [
  { title: 'Find slips by team and outcome', objective: 'Maximize', expression: 'return set.slips.filter(slip.selections.any(match.home == "Leipzig" && event.name == "Home win" && event.multiplier >= 2)).count()', explanation: 'All three conditions must hold for the same selected event.' },
  { title: 'Count selected matches by sport', objective: 'Minimize', expression: 'return set.slips.sum(slip.matches.filter(match.sport == "Football").count())', explanation: 'Counts distinct selected matches per slip, then sums across slips.' },
  {
    title: 'Compare the number of slips',
    objective: 'Minimize',
    expression: 'return set.count',
    explanation: 'Returns the number of slips in each fully prepared candidate.'
  },
  {
    title: 'Count slips that meet a condition',
    objective: 'Maximize',
    expression: 'return set.slips.filter(events >= 3).count()',
    explanation: 'Filters out slips with fewer than three events and returns the count.'
  },
  {
    title: 'Select one slip, then use an attribute',
    objective: 'Maximize',
    expression: 'chosen = set.slips.filter(events >= 3).minBy(stake)\nreturn chosen.payout - set.totalStake',
    explanation: 'Selects the matching slip with the smallest stake, then computes the displayed expression. A candidate with no matching slip cannot be scored.'
  },
  {
    title: 'Use a ranked slip',
    objective: 'Minimize',
    expression: 'chosen = set.slips.nthLargest(multiplier, 2)\nreturn chosen.stake',
    explanation: 'Selects the slip with the second-largest multiplier and returns its stake. Ranks start at 1.'
  },
  {
    title: 'Combine two filtered collections',
    objective: 'Maximize',
    expression: 'small = set.slips.filter(events <= 2)\nlarge = set.slips.filter(events >= 3)\nreturn large.count() - small.count()',
    explanation: 'Uses two named collections and returns the difference between their sizes.'
  }
] as const;

const slipFields = [
  ['stake', 'Amount staked on the slip.'],
  ['payout', 'Potential payout for this slip.'],
  ['multiplier', 'Final combined multiplier.'],
  ['selections / eventList', 'Collection of selected events. slip.events.any(...) and other collection calls also work.'],
  ['matches', 'Distinct matches represented on this slip.'],
  ['eventCount', 'Alias for the legacy numeric events field.'],
  ['events', 'Number of final events, including any appended bonus event.'],
  ['profit', 'Slip payout minus slip stake.'],
] as const;

const setFields = [
  ['set.slips', 'The collection of final slips.'],
  ['set.count', 'Number of slips.'],
  ['set.totalStake', 'Sum of all slip stakes.'],
  ['set.totalPayout / set.payout', 'Lowest potential individual slip payout.'],
  ['set.profit', 'Set payout minus total stake (including bonus stake).'],
] as const;

const functions = [
  ['filter(condition)', 'Keep matching slips.', 'filter(events >= 3)'],
  ['minBy(attribute)', 'Select the slip with the smallest value.', 'minBy(stake)'],
  ['maxBy(attribute)', 'Select the slip with the largest value.', 'maxBy(payout)'],
  ['nthLargest(attribute, n)', 'Select the nth largest slip.', 'nthLargest(multiplier, 2)'],
  ['nthSmallest(attribute, n)', 'Select the nth smallest slip.', 'nthSmallest(stake, 2)'],
  ['sum(attribute)', 'Add all matching values.', 'sum(stake)'],
  ['avg(attribute)', 'Average all matching values.', 'avg(multiplier)'],
  ['count()', 'Count the matching slips.', 'count()'],
  ['any(condition)', 'True if at least one row matches.', 'any(stake > 0)'],
  ['all(condition)', 'True if every row matches (including empty collections).', 'all(stake > 0)'],
  ['none(condition)', 'True if no row matches.', 'none(stake > 0)'],
] as const;

function CodeBlock({ text }: { text: string }): JSX.Element {
  return <pre style={{
    margin: '6px 0', padding: 10, borderRadius: 8,
    background: '#f5f7fb', color: '#25324b', fontSize: '0.85rem',
    whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'
  }}><code>{text}</code></pre>;
}

function FieldList({ fields }: { fields: readonly (readonly [string, string])[] }): JSX.Element {
  return <dl style={{ display: 'grid', gap: 8, margin: '8px 0' }}>
    {fields.map(([name, description]) => <div key={name}>
      <dt style={{ fontWeight: 600, overflowWrap: 'anywhere' }}><code>{name}</code></dt>
      <dd style={{ margin: '3px 0 0' }}>{description}</dd>
    </div>)}
  </dl>;
}

/** Read-only guide to the existing custom ranking language. */
export function FormulaHelp(): JSX.Element {
  return <article aria-label="Formula guide" style={{ display: 'grid', gap: 18, minWidth: 0, fontSize: '0.9rem', lineHeight: 1.5 }}>
    <section>
      <h3>How to use formulas</h3>
      <p>A ranking formula returns one numerical score for every prepared set.
        Maximize keeps the largest score; Minimize keeps the smallest.
        Select Default to restore the original comparator.</p>
      <ol style={{ paddingLeft: 20 }}>
        <li>Open Best-set criterion and choose New formula.</li>
        <li>Enter a name and choose Maximize or Minimize.</li>
        <li>End with a numeric return to rank sets, or use highlights alone to keep default ranking.</li>
        <li>Select Validate, then Save and select.</li>
        <li>Generate slips. Test on current result checks only the displayed sample.</li>
      </ol>
      <p className="muted">One selected criterion applies to every parameter set in the builder. Formulas do not change the stake allocation rules.</p>
    </section>
    <section>
      <h3>Highlight slips</h3>
      <p>Use a slip or a collection. Blue is the default. The last matching color wins.
        Use a variable like longSlips because set is reserved.</p>
      <CodeBlock text={'longSlips = set.slips.filter(events > 5)\nhighlight(longSlips);\nslip = set.slips.maxBy(stake)\nhighlight(slip, rgb(255, 128, 0));'}/>
      <p>Use quoted hex, a quoted RGB string or rgb(red, green, blue) with whole numbers from 0 to 255.
        A missing highlight target colors nothing. A tied maxBy selects the first slip.</p>
      <CodeBlock text={'highlight(set.slips.filter(slip.bonusSlip), "#16a34a")\nreturn set.profit + set.bonusStake'}/>
      <p>Place highlights before return. Without a return, the generator uses its default arbitrage ranking
        and ignores the direction. Each component of a combined set is colored individually.
        A merged ticket keeps the first available highlight.</p>
    </section>
    <section>
      <h3>Examples</h3>
      <div style={{ display: 'grid', gap: 12 }}>
        {examples.map(example => <div key={example.title} style={{ border: '1px solid #dfe5ef', borderRadius: 8, padding: 10, minWidth: 0 }}>
          <strong>{example.title}</strong>
          <div className="muted">Objective: {example.objective}</div>
          <CodeBlock text={example.expression}/>
          <p style={{ margin: '4px 0 0' }}>{example.explanation}</p>
        </div>)}
      </div>
    </section>
    <section>
      <h3>Slip attributes</h3>
      <p>Inside a collection operation, use a field directly, for example <code>events</code> or <code>slip.events</code>. After selecting a slip into a named variable, use <code>chosen.stake</code> or another field.</p>
      <FieldList fields={slipFields}/>
    </section>
    <section>
      <h3>Event and match attributes</h3>
      <FieldList fields={[
        ['event.name / event.multiplier / event.bonusMatch', 'Selected outcome label, quoted multiplier and bonus flag.'],
        ['event.match / match', 'Match associated with the selected event.'],
        ['match.home / match.away / match.name / match.id', 'Team names, display name and identifier.'],
        ['match.sport / match.startTime / match.setAside', 'Configured sport, start time string and set-aside flag.'],
        ['match.events', 'Selected events for this match on the current slip, not all offered outcomes.'],
      ]}/>
      <p>Use double-quoted strings, true and false, == and !=. Strings support contains, startsWith, endsWith, lower and upper. Comparisons are case-sensitive. Missing historical metadata is represented by empty strings or false. Collection operations work on slips, events and matches.</p>
      <CodeBlock text={'return set.slips.filter(slip.matches.any(match.away.lower().contains("dortmund"))).count()'}/>
    </section><section>
      <h3>Set attributes</h3>
      <FieldList fields={setFields}/>
      <p className="muted">
        To add individual potential payouts, use <code>set.slips.sum(payout)</code>.
        Neither this sum nor the minimum is a guarantee of actual winnings.
        The formula's profit includes all stake; the existing Bonus-mode result display may use non-bonus stake instead.
      </p>
    </section>
    <section>
      <h3>Parameter set attributes</h3>
      <p>Use <code>params</code> to read the parameter set currently being generated. Each candidate uses its own request values; the amount is the evaluated numeric input.</p>
      <FieldList fields={[
        ['params.amount', 'Configured amount (meaning depends on method).'],
        ['params.method', 'Stake method: "Bonus", "Total", or "payout".'],
        ['params.minimumMultiplier', 'Configured minimum individual event multiplier.'],
        ['params.numberOfEventPerSlip', 'Configured number of matches per slip before summarization or appended bonus events.'],
        ['params.summarize', 'Whether summarization is enabled (boolean).'],
        ['slip.bonusSlip', 'True for a designated bonus slip.'],
        ['set.bonusStake', 'Sum of stakes on designated bonus slips; zero if none.'],
      ]}/>
      <CodeBlock text={'bonus = set.slips.filter(events >= 3 && slip.selections.all(event.multiplier >= params.minimumMultiplier)).minBy(multiplier)\nreturn set.profit + bonus.stake'}/>
      <p>Test on current result uses the current primary parameter card for a single displayed set. Parameter-dependent formulas cannot score a combined result in this preview. Existing formulas without parameter references still work.</p>
    </section><section>
      <h3>Collection functions</h3>
      <p>Start with <code>set.slips</code> or a filtered collection. Selection functions return a slip; filters return another collection; aggregates return a number.</p>
      <dl style={{ display: 'grid', gap: 12, margin: '8px 0' }}>
        {functions.map(([name, description, example]) => <div key={name}>
          <dt style={{ fontWeight: 600, overflowWrap: 'anywhere' }}><code>{name}</code></dt>
          <dd style={{ margin: '3px 0 0' }}>{description}<CodeBlock text={'set.slips.' + example}/></dd>
        </div>)}
      </dl>
    </section>
    <section>
      <h3>Conditions and arithmetic</h3>
      <FieldList fields={[
        ['+ - * / %', 'Addition, subtraction, multiplication, division and remainder.'],
        ['< <= > >= == !=', 'Compare numeric values; equality also supports strings and booleans.'],
        ['&& || !', 'And, or, not.'],
        ['( )', 'Control the order of operations.'],
      ]}/>
      <CodeBlock text={'selected = set.slips.filter(events >= 2 && events <= 4)\nreturn selected.count()'}/>
      <p>Use a dot for decimals, such as <code>2.5</code>. Optional <code>let</code> and semicolons are supported for variable assignments. Names and functions are case-sensitive.</p>
    </section>
    <section>
      <h3>Invalid or missing values</h3>
      <ul style={{ paddingLeft: 20 }}>
        <li>A return expression must produce a number. Lists, individual slips and conditions cannot be returned as the final score.</li>
        <li>Selections with no match, unavailable ranks, empty averages and division by zero exclude that candidate. An empty sum or count returns zero.</li>
        <li>Equal scores retain the first candidate. Equal slip ranks retain their order.</li>
        <li>Formulas are read-only; loops, arbitrary JavaScript and mutation are not supported.</li>
      </ul>
    </section>
  </article>;
}
