# Two finished parts

Send one as it is, with other `parameters` for the person's sizes.

## Phone stand

`slot` is the phone's thickness with its case + 2, `cable` the gap for the plug.

```json
{"version":1,"name":"Phone stand","parameters":{"width":76,"slot":14,"wall":5,"lip":17,"cable":13},
"steps":[
 {"shape":"prism","height":"$width","points":[[0,0],[90,0],[90,"$wall"],[{"param":"slot","offset":11.4},"$wall"],[{"param":"slot","offset":44.2},95],[{"param":"slot","offset":37.8},95],[{"param":"slot","offset":5},"$wall"],["$wall","$wall"],["$wall","$lip"],[0,"$lip"]]},
 {"shape":"prism","height":"$width","points":[[24,4],[72,4],[43,56],[41,56]]},
 {"op":"cut","shape":"prism","height":200,"points":[[36,9.5],[60,9.5],[45,36],[44,36]]},
 {"op":"cut","shape":"box","size":[40,40,"$cable"],"at":[5,18,0]}
]}
```

## Shelf bracket

`arm` runs under the shelf, `drop` down the wall. The hole through the brace lets a screwdriver reach the lower screw.

```json
{"version": 1, "name": "Shelf bracket", "parameters": {"arm": 150, "drop": 120, "thick": 8, "width": 30, "screw": 4.5, "head": 9}, "steps": [{"shape": "prism", "height": "$width", "points": [[0, 0], ["$arm", 0], ["$arm", "$thick"], ["$thick", "$thick"], ["$thick", "$drop"], [0, "$drop"]]}, {"shape": "prism", "height": "$width", "points": [[6, 96], [112, 6], [124, 6], [6, 107]]}, {"op": "cut", "shape": "cylinder", "diameter": "$screw", "height": 60, "rotate": [0, 90, 0], "at": [0, 112, 0]}, {"op": "cut", "shape": "cylinder", "diameter": "$screw", "height": 60, "rotate": [0, 90, 0], "at": [0, 30, 0]}, {"op": "cut", "shape": "cylinder", "diameter": "$screw", "diameter_top": "$head", "height": 2.6, "rotate": [0, 90, 0], "at": [6.8, 112, 0]}, {"op": "cut", "shape": "cylinder", "diameter": "$screw", "diameter_top": "$head", "height": 2.6, "rotate": [0, 90, 0], "at": [6.8, 30, 0]}, {"op": "cut", "shape": "cylinder", "diameter": "$screw", "height": 60, "rotate": [90, 0, 0], "at": [135, 0, 0]}, {"op": "cut", "shape": "cylinder", "diameter": 11, "height": 130, "rotate": [0, 90, 0], "at": [75, 30, 0]}]}
```
