--------------------------- MODULE Checkpoint ---------------------------
EXTENDS Naturals, FiniteSets
CONSTANTS Players, RequireAll
VARIABLES live, pending, disk, copies, accepted, phase
vars == <<live, pending, disk, copies, accepted, phase>>

\* One live row. Each player's word is a distinct immutable token.
\* copies is the set of sockets holding the LATEST revision. Older versions
\* cannot supersede a newer durable checkpoint. live is a set of seat IDs.
Init == /\ live = Players /\ pending = {} /\ disk = {}
        /\ copies = {} /\ accepted = {} /\ phase = "open"

Submit(p, ok) ==
  /\ phase = "open" /\ p \in live \ pending /\ ok \subseteq live
  /\ pending' = pending \cup {p}
  /\ accepted' = accepted \cup {p}
  /\ phase' = IF pending' = Players THEN "revealed" ELSE "open"
  /\ LET save == phase' = "revealed" \/ ok = {} \/ (RequireAll /\ ok # live)
     IN /\ disk' = IF save THEN pending' ELSE disk
        /\ copies' = IF save THEN {} ELSE ok
  /\ UNCHANGED live

\* A normal close commits pending words. A lost socket can disappear
\* without running a handler. Hibernation discards all in-process memory.
Close(p) ==
  /\ p \in live /\ live' = live \ {p}
  /\ disk' = pending /\ copies' = {}
  /\ UNCHANGED <<pending, accepted, phase>>
Lose(p) ==
  /\ p \in live /\ live' = live \ {p} /\ copies' = copies \ {p}
  /\ UNCHANGED <<pending, disk, accepted, phase>>
Wake ==
  /\ live # {}
  /\ pending' = IF copies # {} THEN pending ELSE disk
  /\ UNCHANGED <<live, copies, disk, accepted, phase>>
\* Complete loss of all links can roll back only uncheckpointed guesses.
\* A separate history records which words have a client receipt.
Crash ==
  /\ live = {} /\ pending' = disk /\ copies' = {}
  /\ UNCHANGED <<disk, live, accepted, phase>>
Rejoin(p) ==
  /\ p \in Players \ live
  /\ live' = live \cup {p}
  /\ pending' = pending \cup ({p} \cap accepted)
  /\ disk' = pending' /\ copies' = {}
  /\ phase' = IF pending' = Players THEN "revealed" ELSE "open"
  /\ UNCHANGED accepted

Next == Wake \/ Crash \/ (\E p \in Players :
           Close(p) \/ Lose(p) \/ Rejoin(p) \/ (\E ok \in SUBSET live : Submit(p,ok)))
Spec == Init /\ [][Next]_vars
Integrity == /\ disk \subseteq pending /\ pending \subseteq accepted
             /\ accepted \subseteq Players /\ copies \subseteq live
NoLostLiveSubmit == (accepted \cap live) \subseteq pending
RevealsDurable == (phase = "revealed") <=> (disk = Players)
FullRecovery == live = Players => pending = accepted
AllAcksDurable == pending = accepted
=============================================================================
