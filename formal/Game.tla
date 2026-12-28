------------------------------- MODULE Game -------------------------------
EXTENDS Naturals, FiniteSets
CONSTANTS Players, Games, Rows
VARIABLES seats, online, game, row, won, submitted, correct, phase, timer, event
vars == <<seats,online,game,row,won,submitted,correct,phase,timer,event>>
\* A label records the transition for temporal checks. A correct pending word
\* unlocks private inspection before the shared reveal.
Missing == seats \ (won \cup submitted)
Last(m,o,a) == IF Cardinality(m)=1 /\ m \subseteq o /\ Cardinality(a)>1
               THEN m ELSE {}
Init == /\ seats = Players /\ online = Players /\ game = 1 /\ row = 0
        /\ won = {} /\ submitted = {} /\ correct = {}
        /\ phase = "playing" /\ timer = {} /\ event = "join"
Step(a,o,w,sub,hits) ==
  LET m == a \ (w \cup sub)
      reveal == phase = "playing" /\ m = {} /\ a # {}
      winners == IF reveal THEN w \cup hits ELSE w
      pending == IF reveal THEN {} ELSE sub
      n == IF reveal /\ sub # {} THEN row+1 ELSE row
      outstanding == a \ (winners \cup pending)
      finished == phase = "over" \/ n = Rows \/ winners = a
  IN /\ seats' = a /\ online' = o /\ row' = n /\ game' = game
     /\ submitted' = pending /\ won' = winners
     /\ correct' = IF reveal THEN {} ELSE hits
     /\ phase' = IF finished THEN "over" ELSE "playing"
     /\ timer' = IF finished \/ n = 0 THEN {} ELSE
           IF ~reveal /\ event' # "guess" /\ Cardinality(Missing)>1 /\ timer # {} /\ Cardinality(a)>1
           THEN outstanding \cap o ELSE Last(outstanding,o,a)

Guess(p,hit) ==
  /\ phase = "playing" /\ p \in online \cap Missing
  /\ event' = "guess"
  /\ Step(seats,online,won,submitted \cup {p},IF hit THEN correct \cup {p} ELSE correct)
Quiet ==
  /\ phase="playing" /\ row > 0 /\ Cardinality(Missing)>1 /\ timer = {}
  /\ Missing \cap online # {}
  /\ timer' = Missing \cap online /\ event' = "quiet"
  /\ UNCHANGED <<seats,online,game,row,won,submitted,correct,phase>>
Timeout ==
  /\ timer # {} /\ event' = "timeout"
  /\ Step(seats,online,won,submitted \cup timer,correct)
Disconnect(p) ==
  /\ p \in online /\ event' = "disconnect"
  /\ Step(seats,online \ {p},won,submitted,correct)
Reconnect(p) ==
  /\ p \in seats \ online /\ event' = "resume"
  /\ Step(seats,online \cup {p},won,submitted,correct)
Expire(p) ==
  /\ p \in seats \ online /\ event' = "expire"
  /\ Step(seats \ {p},online,won \ {p},submitted \ {p},correct \ {p})
Start(p) ==
  /\ phase = "over" /\ p \in online /\ game < Games
  /\ game' = game+1 /\ row' = 0 /\ won' = {} /\ submitted' = {}
  /\ correct' = {} /\ phase' = "playing" /\ timer' = {}
  /\ event' = "button" /\ UNCHANGED <<seats,online>>
Next == Quiet \/ Timeout \/ (\E p \in Players :
           Disconnect(p) \/ Reconnect(p) \/ Expire(p) \/ Start(p)
           \/ Guess(p,TRUE) \/ Guess(p,FALSE)) \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Timeout) /\ WF_vars(Quiet)
Valid == /\ online \subseteq seats /\ seats \subseteq Players
         /\ won \subseteq seats /\ submitted \subseteq seats \ won
         /\ correct \subseteq submitted /\ row \in 0..Rows
         /\ (phase = "playing" => Missing # {} /\ row < Rows)
         /\ (phase = "over" => submitted = {} /\ timer = {})
TimerEligible == /\ (row=0 => timer={})
                 /\ timer \subseteq (Missing \cap online)
                 /\ (timer # {} => Cardinality(seats)>1 /\ timer = Missing \cap online)
                 /\ (phase="playing" /\ row > 0 /\ Cardinality(Missing)=1 => timer = Last(Missing,online,seats))
Visible(p) == IF phase="over" \/ p \in (won \cup correct) THEN seats ELSE {p}
Visibility == \A p \in seats :
  /\ (p \in correct => Visible(p) = seats)
  /\ (phase="over" => Visible(p) = seats)
  /\ (p \in won => submitted \subseteq Visible(p))
  /\ (phase="playing" /\ p \notin (won \cup correct) => Visible(p) = {p})
ManualOnly == [][(game' # game => phase="over" /\ event'="button" /\ online # {})
                 /\ (phase="over" /\ event'# "button" => phase'="over")
                 /\ (game' = game => row' >= row)
                 /\ (won' \ won # {} => row' > row)]_vars
TimerProgress == \A p \in Players : (timer={p}) ~> (timer # {p} \/ phase="over" \/ row=Rows)
=============================================================================
