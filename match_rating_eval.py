"""Reproduce the score backtests from match-rating-research.md (NumPy, SciPy)."""

import re
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares
from scipy.special import expit


SOURCE = Path(__file__).with_name("match-rating-research.md")
BASE = ("participation", "damage_share", "death_share", "taken_share", "heal_share")
WITH_DEATH_RATE = (*BASE, "deaths_per_minute")
WITH_HEAL_SATURATION = (*BASE[:-1], "saturated_heal_share")
COMBINED = (*WITH_HEAL_SATURATION, "deaths_per_minute")
SPLIT = ("kill_share_team", "assists_per_team_kill", *COMBINED[1:])
MODELS = (
    ("Linear clipped", BASE, "linear"),
    ("Bounded baseline", BASE, "squared"),
    ("Bounded baseline, soft L1", BASE, "soft_l1"),
    ("Deaths per minute", WITH_DEATH_RATE, "squared"),
    ("Saturated healing", WITH_HEAL_SATURATION, "squared"),
    ("Combined", COMBINED, "squared"),
    ("Combined, soft L1", COMBINED, "soft_l1"),
    ("Combined + split participation", SPLIT, "squared"),
    ("Combined + split participation, soft L1", SPLIT, "soft_l1"),
    ("Combined + squared taken share", (*COMBINED, "taken_share_squared"), "squared"),
)


def ratio(numerator, denominator):
    return np.divide(numerator, denominator, out=np.zeros_like(numerator), where=denominator > 0)


def scoreboard_features(stats, won, minutes):
    kills, deaths, assists, damage, taken, healing = np.asarray(stats, dtype=float).T
    team_kills = (won[:, None] == won) @ kills
    heal_share = ratio(healing, healing.sum())
    taken_share = ratio(taken, taken.sum())
    return {
        "participation": ratio(kills + assists, team_kills),
        "damage_share": ratio(damage, damage.sum()),
        "death_share": ratio(deaths, deaths.sum()),
        "taken_share": taken_share,
        "heal_share": heal_share,
        "deaths_per_minute": deaths / minutes,
        "saturated_heal_share": heal_share / (0.10 + heal_share),
        "kill_share_team": ratio(kills, team_kills),
        "assists_per_team_kill": ratio(assists, team_kills),
        "taken_share_squared": (taken_share - 0.10) ** 2,
    }


def read_matches():
    source = SOURCE.read_text(encoding="utf-8-sig")
    sections = re.split(r"^### (\d+) · \d+[ \t]*$", source, flags=re.MULTILINE)
    features, labels, groups, players = [], [], [], []
    for number, body in zip(sections[1::2], sections[2::2]):
        match = int(number)
        if not 1 <= match <= 18:
            continue
        minutes = int(re.search(r"(\d+) 分钟", body)[1])
        stats, won, scores, names = [], [], [], []
        for line in body.splitlines():
            if not line.startswith("|"):
                continue
            cells = [cell.strip() for cell in line.strip("|").split("|")]
            champion, result, kda, _, _, damage, taken, healing, score = cells[:9]
            if not re.fullmatch(r"\d+/\d+/\d+", kda):
                continue
            stats.append([*map(int, kda.split("/")), int(damage), int(taken), int(healing)])
            won.append({"胜": True, "负": False}[result])
            scores.append(float(score))
            names.append(champion)
        if len(stats) != 10 or sum(won) != 5 or minutes <= 0:
            raise ValueError(f"Invalid scoreboard in match {match:02}")
        features.append(scoreboard_features(stats, np.asarray(won), minutes))
        labels.extend(scores)
        groups.extend([match] * len(stats))
        players.extend(names)
    groups = np.asarray(groups)
    if not np.array_equal(groups, np.repeat(np.arange(1, 19), 10)):
        raise ValueError("Expected scoreboards 01 through 18 in document order")
    columns = {key: np.concatenate([game[key] for game in features]) for key in features[0]}
    return columns, np.asarray(labels), groups, np.asarray(players)


def fit(x, y, loss):
    center = x.mean(axis=0)
    scale = x.std(axis=0)
    scale[scale == 0] = 1
    design = np.column_stack((np.ones(len(y)), (x - center) / scale))
    beta = np.linalg.lstsq(design, y, rcond=None)[0]
    if loss != "linear":
        # At z=0 the logistic link has value 10.5 and slope 3.75.
        beta[0] -= 10.5
        beta /= 3.75

        def residual(weights):
            return 3 + 15 * expit(design @ weights) - y

        def jacobian(weights):
            p = expit(design @ weights)
            return (15 * p * (1 - p))[:, None] * design

        for objective in ("linear", "soft_l1") if loss == "soft_l1" else ("linear",):
            result = least_squares(
                residual, beta, jac=jacobian, loss=objective, f_scale=0.10,
                ftol=1e-10, xtol=1e-10, gtol=1e-10, max_nfev=1000,
            )
            if not result.success:
                raise RuntimeError(result.message)
            beta = result.x

    # Return coefficients for the original, unstandardized features.
    weights = beta[1:] / scale
    return beta[0] - center @ weights, weights


def predict(x, params, loss):
    intercept, weights = params
    z = intercept + x @ weights
    return np.clip(z, 3, 18) if loss == "linear" else 3 + 15 * expit(z)


def print_coefficients(title, feature_names, params):
    intercept, weights = params
    print(f"\n{title}")
    for feature, coefficient in zip(("intercept", *feature_names), (intercept, *weights)):
        print(f"  {feature:<24} {coefficient: .10f}")


def main():
    columns, actual, groups, players = read_matches()
    first_batch = groups <= 5
    holdout = {}
    oof = {}
    for name, feature_names, loss in MODELS:
        x = np.column_stack([columns[key] for key in feature_names])
        params = fit(x[first_batch], actual[first_batch], loss)
        holdout[name] = predict(x, params, loss)
        oof[name] = np.empty_like(actual)
        for group in np.unique(groups):
            train = groups != group
            fold_params = fit(x[train], actual[train], loss)
            oof[name][~train] = predict(x[~train], fold_params, loss)

        if name == "Combined":
            combined_params = params
            combined_all_params = fit(x, actual, loss)

    test = ~first_batch
    ref_x = np.column_stack([columns[key] for key in BASE])
    references = (
        ("Linear clipped", "linear", (-1.4634177417, 12.2960686619, 30.8533028468,
                                   -26.8450312436, 16.9100570468, 5.8498808674)),
        ("Bounded baseline", "squared", (-4.2184650373, 4.1983662148, 12.4990508845,
                                        -7.5796462337, 3.7424896775, 2.4330521416)),
    )
    for name, loss, (intercept, *weights) in references:
        published = predict(ref_x, (intercept, np.asarray(weights)), loss)
        np.testing.assert_allclose(published, holdout[name], atol=0.001, rtol=0)

    for title, predictions, mask in (
        ("First 5 fit, next 13 evaluated", holdout, test),
        ("Leave one match out", oof, np.ones(len(actual), dtype=bool)),
    ):
        y = actual[mask]
        segments = (np.ones(len(y), dtype=bool), y <= 5, (y > 5) & (y < 15), y >= 15)
        print(f"\n{title}")
        print(f"{'MAE':<41} {'All':>9}{'<=5':>9}{'5<y<15':>9}{'>=15':>9}")
        print(f"{'Count':<41}", "".join(f"{segment.sum():9d}" for segment in segments))
        for name, values in predictions.items():
            errors = np.abs(values[mask] - y)
            print(f"{name:<41}", "".join(f"{errors[segment].mean():9.3f}" for segment in segments))

    print_coefficients("Combined coefficients, fitted on 01-05", COMBINED, combined_params)
    print_coefficients("Combined coefficients, fitted on 01-18", COMBINED, combined_all_params)
    print("\nFixed split, comparison with bounded baseline")
    combined_error = holdout["Combined"] - actual
    baseline_error = holdout["Bounded baseline"] - actual
    gain = np.abs(baseline_error) - np.abs(combined_error)
    gains = np.array([gain[groups == group].mean() for group in np.unique(groups[test])])
    print(f"  Mean MAE gain {gains.mean():.3f}. Improved matches {(gains > 0).sum()}/{len(gains)}.")
    print("  Per-match gains 06-18", np.round(gains, 3))
    for start, end in ((6, 14), (15, 18)):
        mask = (groups >= start) & (groups <= end)
        print(f"  Matches {start:02}-{end:02}, MAE: baseline {np.abs(baseline_error[mask]).mean():.3f}, "
              f"combined {np.abs(combined_error[mask]).mean():.3f}")
    for mask in ((actual <= 5) & test, (actual >= 15) & test):
        print(f"  Mean signed error: baseline {baseline_error[mask].mean():+.3f}, "
              f"combined {combined_error[mask].mean():+.3f}")
    for i in np.flatnonzero((groups == 10) & (players == "寒冰射手")):
        print(f"  Match 10 Ashe: actual {actual[i]:.1f}, baseline {holdout['Bounded baseline'][i]:.3f}, "
              f"combined {holdout['Combined'][i]:.3f}.")


if __name__ == "__main__":
    main()
