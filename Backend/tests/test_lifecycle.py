import pytest

from app.domain.lifecycle import (
    TRANSITIONS,
    Action,
    Actor,
    IssueStatus,
    Role,
    TransitionError,
    allowed_actions,
    apply,
)

S = IssueStatus
officer = Actor(Role.OFFICER)
assigned_engineer = Actor(Role.ENGINEER, is_assignee=True)
other_engineer = Actor(Role.ENGINEER, is_assignee=False)
reporter = Actor(Role.CITIZEN, is_reporter=True)
bystander = Actor(Role.CITIZEN, is_reporter=False)
system = Actor(Role.SYSTEM)


def test_happy_path() -> None:
    s = apply(S.OPEN, Action.ASSIGN, officer)
    s = apply(s, Action.START, assigned_engineer)
    s = apply(s, Action.RESOLVE, assigned_engineer)
    assert apply(s, Action.CONFIRM, reporter) is S.VERIFIED


def test_dispute_reopens_and_work_restarts() -> None:
    s = apply(S.RESOLVED, Action.DISPUTE, reporter)
    assert s is S.REOPENED
    assert apply(s, Action.START, assigned_engineer) is S.IN_PROGRESS


@pytest.mark.parametrize(
    ("status", "action", "actor", "code"),
    [
        (S.OPEN, Action.RESOLVE, assigned_engineer, "invalid_transition"),  # skip steps
        (S.VERIFIED, Action.DISPUTE, reporter, "invalid_transition"),  # terminal
        (S.OPEN, Action.ASSIGN, assigned_engineer, "forbidden"),
        (S.IN_PROGRESS, Action.RESOLVE, other_engineer, "not_assignee"),
        (S.RESOLVED, Action.CONFIRM, bystander, "not_reporter"),
        (S.RESOLVED, Action.CONFIRM, officer, "forbidden"),
        (S.RESOLVED, Action.AUTO_VERIFY, officer, "forbidden"),
        (S.IN_PROGRESS, Action.REJECT, officer, "invalid_transition"),
    ],
)
def test_rejections(status: S, action: Action, actor: Actor, code: str) -> None:
    with pytest.raises(TransitionError) as exc:
        apply(status, action, actor)
    assert exc.value.code == code


def test_terminal_states_only_allow_restore() -> None:
    assert allowed_actions(S.VERIFIED, officer) == []
    assert allowed_actions(S.REJECTED, officer) == [Action.RESTORE]


def test_allowed_actions_for_reporter_on_resolved() -> None:
    assert set(allowed_actions(S.RESOLVED, reporter)) == {Action.CONFIRM, Action.DISPUTE}


def test_every_action_defined_once() -> None:
    actions = [t.action for t in TRANSITIONS]
    assert len(actions) == len(set(actions)) == len(Action)


def test_auto_verify_is_system_only() -> None:
    assert apply(S.RESOLVED, Action.AUTO_VERIFY, system) is S.VERIFIED
