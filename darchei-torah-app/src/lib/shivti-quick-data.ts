// Shivti Quick pilot data — ISOLATED side project (branch shivti-quick).
// Keep-ranges computed from word timestamps in public/shivti-transcripts/*.json.
// Paragraphs classified KEEP/CUT by hand; conservative (unsure = keep).
// Reverting Shivti Quick = delete this file + src/app/quick.tsx + src/app/quick/.

export type QuickShiur = {
  id: string;
  title: string;
  rabbi: string;
  originalSeconds: number;
  quickSeconds: number;
  keepRanges: [number, number][];
  cutSummary: string;
};

export const QUICK_SHIURIM: QuickShiur[] = [
  {
    "id": "1VQWa7lHBgqujcUVBrQqk0DIXup1D48mY",
    "title": "Parshas Vayeishev — Being a Dreamer",
    "rabbi": "Rabbi Y Feldstein",
    "originalSeconds": 1237,
    "quickSeconds": 837,
    "keepRanges": [
      [
        118.5,
        237.0
      ],
      [
        359.6,
        465.1
      ],
      [
        469.1,
        675.8
      ],
      [
        810.3,
        892.6
      ],
      [
        913.6,
        1237.3
      ]
    ],
    "cutSummary": "Intro chatter before the shiur; Lakewood trip story setup; Nakdimon ben Guryon story (second full story for the same point)"
  },
  {
    "id": "1KF0i1dpuw5THaqLBKWTUKt_o9Yo8fPjH",
    "title": "Parshas Bo — The Ramban at the End of Parshas Bo",
    "rabbi": "Reb Sruly Bornstein",
    "originalSeconds": 1630,
    "quickSeconds": 1268,
    "keepRanges": [
      [
        0,
        119.9
      ],
      [
        239.7,
        793.4
      ],
      [
        797.5,
        1080.4
      ],
      [
        1199.7,
        1320.2
      ],
      [
        1439.6,
        1630.7
      ]
    ],
    "cutSummary": "Detailed mitzvah-count list; full Shabbos pesukim read aloud; travel-the-world digression. Dense shiur — little fat"
  },
  {
    "id": "1kpi_ZtdVAm4GXPJrYXEnXg6gFXypEtwx",
    "title": "Parshas Yisro — A Relationship Without Intermediaries",
    "rabbi": "Reb Sruly Bornstein",
    "originalSeconds": 1099,
    "quickSeconds": 861,
    "keepRanges": [
      [
        0,
        240.2
      ],
      [
        359.7,
        840.7
      ],
      [
        959.6,
        1099.5
      ]
    ],
    "cutSummary": "Recap list of the five mitzvos already covered; recap of previous shiurim on nesayon/yirah"
  },
  {
    "id": "1-6UiPU_e13vFhe8jB7fidRpN4bBdM56K",
    "title": "שימת לב (Simas Lev)",
    "rabbi": "R' Yehoshua Rosenberg",
    "originalSeconds": 942,
    "quickSeconds": 788,
    "keepRanges": [
      [
        35.2,
        720.0
      ],
      [
        839.1,
        942.3
      ]
    ],
    "cutSummary": "Koheles side-vort (lev chacham limino) — separate point from the main yesod. Otherwise tight; little fat"
  },
  {
    "id": "1eVK_cIlv9omLxh69KWlhpsYSYTrTl0CQ",
    "title": "מלחמתה של תורה (Milchamta shel Torah)",
    "rabbi": "R' Yehoshua Rosenberg",
    "originalSeconds": 866,
    "quickSeconds": 596,
    "keepRanges": [
      [
        1.2,
        240.1
      ],
      [
        359.8,
        580.0
      ],
      [
        610.7,
        720.2
      ],
      [
        839.1,
        866.4
      ]
    ],
    "cutSummary": "Kushya repeated a second time; intimidating-chavrusa extra example"
  },
  {
    "id": "1EM60bWc_0EMOSzfI7WyAW9cmc5MMU-9y",
    "title": "Parshas Nasso — Geder of Limud HaTorah",
    "rabbi": "Rabbi Dov Kielson",
    "originalSeconds": 1699,
    "quickSeconds": 1252,
    "keepRanges": [
      [
        48.0,
        377.3
      ],
      [
        381.2,
        479.2
      ],
      [
        599.2,
        898.1
      ],
      [
        915.1,
        1079.9
      ],
      [
        1081.2,
        1085.0
      ],
      [
        1100.0,
        1197.7
      ],
      [
        1439.2,
        1699.1
      ]
    ],
    "cutSummary": "Lulav/expiration-date joke digression; setup aside; Yerushalmi diamond/mezuzah story (extra story)"
  },
  {
    "id": "1oDBEj3HMW80_flv58_EuwCrz45SA41H9",
    "title": "Parshas Lech Lecha — The Tongue Is the Pen of the Mind",
    "rabbi": "Rabbi Dov Kielson",
    "originalSeconds": 1377,
    "quickSeconds": 1083,
    "keepRanges": [
      [
        116.0,
        172.3
      ],
      [
        177.0,
        599.5
      ],
      [
        602.4,
        675.3
      ],
      [
        719.3,
        838.6
      ],
      [
        960.9,
        1026.4
      ],
      [
        1029.9,
        1376.8
      ]
    ],
    "cutSummary": "Stenographer/typewriter audience chatter; faces-are-different digression; leading silence"
  },
  {
    "id": "1-2XToUN0a-GElqbKkWvYEAZ-Y-DW1Jja",
    "title": "Shmuz — Parshas Noach",
    "rabbi": "Rabbi Y Feldstein",
    "originalSeconds": 1104,
    "quickSeconds": 770,
    "keepRanges": [
      [
        28.0,
        538.1
      ],
      [
        720.0,
        872.7
      ],
      [
        876.4,
        959.2
      ],
      [
        1079.4,
        1104.3
      ]
    ],
    "cutSummary": "Kelm window-shade story; Rav Avigdor Miller locks story; Yom Kippur walk anecdote"
  }
];
