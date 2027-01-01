"""Run with python -m unittest discover -s scripts."""

import unittest
from collections import defaultdict
from datetime import datetime

from annual_stories import battle, habit, lab, partners, skill


def game(index, **values):
    return dict(dict(ts=1_800_000_000_000 + index * 1200000, when=datetime(2026, 1, 1),
                     sec=900, row={"damage": 1000}, champ="A", roles=[], win=index % 2,
                     augs=[], items=[], buddies=set(), foes=set(), ally={}), **values)


class StoryTests(unittest.TestCase):
    def test_same_cohort_and_sixty_minute_boundary(self):
        games = [game(i) for i in range(4)]
        games.append(game(4, ts=games[-1]["ts"] + (900 + 3600) * 1000))
        games.append(game(5, ts=games[-1]["ts"] + (900 + 3600) * 1000 + 1))
        info = habit(games)
        self.assertEqual([r["n"] for r in info["rounds"]], [1]*5)
        self.assertEqual([r["again"] for r in info["after"]], [2, 2])

    def test_extreme_ties_and_duration_buckets(self):
        games = [game(i, score=[20+d, 20], diff=d, win=int(d < 0))
                 for i, d in enumerate([-10, -9, 0, 9, 10, 10])]
        info = battle(games)
        self.assertEqual([r["n"] for r in info["margins"]], [1, 1, 1, 1, 2])
        self.assertEqual(len(info["extremes"][1]["ties"]), 1)
        self.assertEqual(info["lengths"][3]["n"], 6)

    def test_missing_metrics_are_not_zero(self):
        data = skill([game(0), game(1, row={"skillshotsHit": 30})])
        self.assertEqual(data["skillshotsHit"]["perMin"], 2)
        self.assertNotIn("skillshotsDodged", data)

    def test_duo_excludes_opponents_from_baseline(self):
        groups = partners([game(0, buddies={"B"}), game(1), game(2, foes={"B"})], {"B"})
        self.assertEqual([r["n"] for r in groups["B"]], [1, 1, 1])
        self.assertEqual(groups["B"][1]["rate"], 100)

    def test_rune_comparison_and_streaks(self):
        games = [game(i, augs=[("X", "彩色")]) for i in range(5)]
        games += [game(5), game(6, augs=[("Y", "金色")])]
        info = lab(games, defaultdict(set))
        self.assertEqual(info["runs"], [1, 5])
        self.assertEqual(info["combos"]["hero"][0]["other"]["n"], 1)
        self.assertEqual(sum(x["n"] for x in info["quality"]), 6)
