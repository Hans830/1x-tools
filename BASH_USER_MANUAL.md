# Slip creation Bash client — user manual

## What this script does

`create-slips.sh` passes the command-line arguments to the Java `SlipCreate` client. The client builds a `CreationPackage` request and sends it to the Java `SlipCreateServer` over HTTP. The server must run on the same computer and reads the input file at the resolved path. The source input file is read; the report is written as a separate neighboring file.

## Installing these files into the project

Extract this package into the project root so the Java files land under `src/main/java/xml_involatilememory/classes/BetAccessories/`. Replace the existing `SlipCreate.java` with the supplied client version, and add `SlipCreateServer.java` beside it. Keep the project's existing domain classes (`BetSlip`, `Match`, `BettingSet`, `ArbitrageMixer`, `SubsetFactory`, and parser classes); the server uses them. Then build the whole project with its normal build tool so the project dependencies are available.

## Requirements

- Java 17 or newer.
- The application classes and required project dependencies must already be compiled.
- By default, the script expects classes under `target/classes` and dependency jars under `target/dependency/`, relative to the script's project root. If your project uses a different layout, set `SLIP_CREATE_CLASSPATH` as described below.

## Start the server

Open a terminal in the project root and start the server:

```bash
java --add-modules jdk.httpserver \
  -cp "target/classes:target/dependency/*" \
  xml_involatilememory.classes.BetAccessories.SlipCreateServer
```

Leave this terminal open while creating slips. The server listens only on `127.0.0.1:8765`; it does not accept requests from other computers.

If the classes or dependencies are in a different location, replace the classpath. For example:

```bash
java --add-modules jdk.httpserver \
  -cp "build/classes/java/main:lib/*" \
  xml_involatilememory.classes.BetAccessories.SlipCreateServer
```

## Run the Bash client

Make the script executable once:

```bash
chmod +x create-slips
```

Then pass one amount mode, its amount, optional settings, and one input file path. The path may appear anywhere among the options. Quote it if it contains spaces.

```bash
./create-slips --bonus 10000 --events-per-slip 2 ./bets.txt
```

The options are:

| Argument | Meaning |
|---|---|
| `--bonus AMOUNT` | Use bonus mode and the given bonus amount. |
| `--total-amount AMOUNT` | Use total-stake mode and the given total amount. |
| `--expected-payout AMOUNT` | Use payout mode and the given target payout. |
| `--summarise` | Enable summary processing. This is the default. |
| `--no-summarise` | Disable summary processing. |
| `--minimum-multiplier VALUE` | Set the minimum multiplier; default is `1.0`. |
| `--events-per-slip 0..255` | Number of events per slip; default is `1`. |
| `INPUT_FILE` | One file path, relative to the directory where you run the Bash script, or an absolute path. It may appear among the options. |
| `--help` | Display command syntax. |

Examples:

```bash
./create-slips ./data/december-bets.txt --total-amount 50000 --events-per-slip 3
./create-slips --expected-payout 75000 --minimum-multiplier 1.8 "/home/hans/bets/December bets.txt"
./create-slips --help
```

Exactly one of `--bonus`, `--total-amount`, and `--expected-payout` is required. Amounts may be integers or decimal numbers written with a period, for example `4567.8`.

## Report file

The server saves the report beside the input file. It adds a suffix containing the mode, amount, and events-per-slip value. For example:

```text
bets_summary_bonus_10000_0_events-2_min-1_0_summarised.txt
```

If the same request is run again, that report file is replaced with the new result. The input file is not overwritten.

## Classpath and server URL overrides

Set `SLIP_CREATE_CLASSPATH` if your compiled classes or libraries use another location:

```bash
export SLIP_CREATE_CLASSPATH="$HOME/my-project/out/production/my-project:$HOME/my-project/lib/*"
./create-slips --bonus 10000 ./bets.txt
```

The client uses `http://127.0.0.1:8765/create` by default. To use another local endpoint, set `SLIP_CREATE_SERVER_URL` for the client and set `SLIP_CREATE_PORT` before starting the server. Keep the server bound to the local machine unless you add authentication and network access controls.

```bash
SLIP_CREATE_SERVER_URL="http://127.0.0.1:9876/create" ./create-slips --bonus 10000 ./bets.txt
```

Start the server on that port with:

```bash
SLIP_CREATE_PORT=9876 java --add-modules jdk.httpserver \
  -cp "target/classes:target/dependency/*" \
  xml_involatilememory.classes.BetAccessories.SlipCreateServer
```

## Errors

- **Could not contact the server:** start `SlipCreateServer` and check that its port matches the client URL.
- **Unknown option or missing amount:** use one amount mode and provide its following numeric value.
- **Could not read the file:** confirm the path is correct from the directory where the client command is run, and that the server process can read it.
- **No matches or no betting sets:** verify the input file contents and the selected event count.
- **Event count above 127:** this is accepted as an unsigned byte from 128 to 255. The record stores the byte's bits; the server converts it back to the unsigned number before generating subsets.

Stop the server with `Ctrl+C` in the server terminal.
