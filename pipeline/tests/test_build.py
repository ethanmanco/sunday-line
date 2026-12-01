"""Driveway points along a road are counted the same way np.isin would."""
import unittest

import numpy as np

from pipeline.build import count_in_sorted


class CountInSorted(unittest.TestCase):
    def test_matches_isin(self):
        rng = np.random.default_rng(1)
        ordered = np.unique(rng.integers(0, 3000, 1000))
        for n in (1, 2, 50, 500):
            values = rng.integers(-50, 3100, n)  # some repeated, some past both ends
            self.assertEqual(count_in_sorted(values, ordered), int(np.isin(values, ordered).sum()))

    def test_ends_and_repeats(self):
        ordered = np.array([3, 7, 9])
        self.assertEqual(count_in_sorted(np.array([2, 3, 9, 9, 10]), ordered), 3)

    def test_nothing_to_match(self):
        self.assertEqual(count_in_sorted(np.array([1, 2]), np.array([], dtype=np.int64)), 0)


if __name__ == "__main__":
    unittest.main()
