import io
import json
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from submit_codex import main


def snapshot(activity=None, dispatch='ctx_a', handle='term_b'):
    return {
        'dispatch': {'id': dispatch, 'assigneeHandle': handle, 'status': 'pending',
                     'hostScope': {'kind': 'local'}, 'capabilityRevokedAt': None},
        'worker': {'dispatchId': dispatch, 'agentTerminalHandle': handle,
                   'state': 'start_unknown', 'stage': 'turn_start_unobserved',
                   'startOptions': {'agent': 'codex', 'mode': {'mode': 'terminal'}}},
        'terminal': {'handle': handle, 'connected': True, 'writable': True},
        'projection': {'stage': {'activity': activity}},
        'observation': {'exactWorker': True, 'agentWait': None},
    }


TIMEOUT = 'timeout'


def unprobed():
    state = snapshot()
    del state['observation']['agentWait']
    return state


class SubmissionTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = directory.name
        self.sent = []
        self.errors = io.StringIO()
        self.enter = ['orca-dev', 'terminal', 'send', '--terminal', 'term_b',
                      '--text', '', '--enter', '--json']

    def check(self, *states, accepted=True, after_enter=None, dispatch='ctx_a', handle='term_b'):
        initial_count = len(self.sent)
        remaining = iter(states)
        replies_after_enter = iter(after_enter if isinstance(after_enter, list) else [after_enter])
        last_after_enter = after_enter[-1] if isinstance(after_enter, list) else after_enter
        clock = [0.0]

        def sleep(seconds):
            clock[0] += seconds

        def run(command, **kwargs):
            if command[1:3] == ['terminal', 'send']:
                self.sent.append(command)
                if accepted == TIMEOUT:
                    clock[0] += kwargs['timeout']
                    raise subprocess.TimeoutExpired(command, kwargs['timeout'])
                result = {'send': {'handle': handle, 'accepted': accepted, 'bytesWritten': int(accepted)}}
            else:
                self.assertEqual(command, ['orca-dev', 'orchestration', 'worker-show',
                                           '--dispatch', dispatch, '--full', '--json'])
                if len(self.sent) > initial_count and after_enter:
                    result = next(replies_after_enter, last_after_enter)
                else:
                    result = next(remaining, states[-1])
                if result == TIMEOUT:
                    clock[0] += kwargs['timeout']
                    raise subprocess.TimeoutExpired(command, kwargs['timeout'])
            return subprocess.CompletedProcess(command, 0, json.dumps({'ok': True, 'result': result}))

        with patch('subprocess.run', run), patch('time.sleep', sleep), \
                patch('time.monotonic', lambda: clock[0]), patch('sys.stderr', self.errors):
            code = main(['orca-dev', dispatch, handle, self.directory])
        self.elapsed = clock[0]
        return code

    def test_slow_turn_needs_no_enter(self):
        self.assertEqual(self.check(snapshot(), snapshot('working')), 0)
        self.assertEqual(self.sent, [])

    def test_completed_needs_no_enter(self):
        done = snapshot()
        done['dispatch']['status'] = 'completed'
        self.assertEqual(self.check(done), 0)
        self.assertEqual(self.sent, [])

    def test_real_enter_receipt_shape_counts_as_accepted(self):
        code = self.check(snapshot(), after_enter=snapshot('working'))
        self.assertEqual(self.sent, [self.enter])
        self.assertEqual(code, 0)

    def test_absent_agent_wait_sends_nothing(self):
        self.assertEqual(self.check(unprobed()), 1)
        self.assertEqual(self.sent, [])
        self.assertIn('ctx_a', self.errors.getvalue())
        self.assertIn('term_b', self.errors.getvalue())

    def test_slow_status_reply_before_enter_is_asked_again(self):
        code = self.check(TIMEOUT, snapshot(), after_enter=snapshot('working'))
        self.assertEqual(self.sent, [self.enter])
        self.assertEqual(code, 0)

    def test_agent_wait_missing_from_one_slow_probe_is_asked_again(self):
        code = self.check(unprobed(), snapshot(), after_enter=snapshot('working'))
        self.assertEqual(self.sent, [self.enter])
        self.assertEqual(code, 0)

    def test_slow_status_reply_after_enter_is_asked_again(self):
        code = self.check(snapshot(), after_enter=[TIMEOUT, unprobed(), snapshot('working')])
        self.assertEqual(self.sent, [self.enter])
        self.assertEqual(code, 0)

    def test_turn_that_shows_late_after_enter_counts_as_started(self):
        code = self.check(snapshot(), after_enter=[snapshot()] * 15 + [snapshot('working')])
        self.assertEqual(self.sent, [self.enter])
        self.assertEqual(code, 0)

    def test_no_enter_while_status_never_answers(self):
        self.assertEqual(self.check(TIMEOUT), 1)
        self.assertEqual(self.sent, [])
        self.assertLess(self.elapsed, 120)

    def test_human_prompt_after_a_slow_reply_receives_nothing(self):
        state = snapshot()
        state['observation']['agentWait'] = {'reason': 'permission'}
        self.assertEqual(self.check(TIMEOUT, state), 1)
        self.assertEqual(self.sent, [])

    def test_ready_input_accepted_receipt_is_started(self):
        state = snapshot()
        state['worker'].update(state='ready', stage='input_accepted')
        state['dispatch']['status'] = 'dispatched'
        self.assertEqual(self.check(state), 0)
        self.assertEqual(self.sent, [])

    def test_retry_dispatch_in_same_call_directory_gets_its_own_enter(self):
        self.assertEqual(self.check(snapshot()), 1)
        retry = dict(dispatch='ctx_c', handle='term_d')
        code = self.check(snapshot(**retry), after_enter=snapshot('working', **retry), **retry)
        self.assertEqual(self.sent, [self.enter, ['orca-dev', 'terminal', 'send', '--terminal',
                                                 'term_d', '--text', '', '--enter', '--json']])
        self.assertEqual(code, 0)

    def test_still_idle_and_retry(self):
        self.assertEqual(self.check(snapshot()), 1)
        self.assertIn('ctx_a', self.errors.getvalue())
        self.assertIn('term_b', self.errors.getvalue())
        self.assertEqual(self.check(snapshot()), 1)
        self.assertEqual(self.sent, [self.enter])

    def test_refused_enter_is_final(self):
        self.assertEqual(self.check(snapshot(), accepted=False), 1)
        self.assertEqual(self.sent, [self.enter])

    def test_slow_enter_reply_is_watched_and_never_resent(self):
        code = self.check(snapshot(), accepted=TIMEOUT, after_enter=snapshot('working'))
        self.assertEqual(self.sent, [self.enter])
        self.assertEqual(code, 0)

    def test_unsafe_targets_receive_nothing(self):
        for field, changes in [
            ('dispatch', {'capabilityRevokedAt': 1}),
            ('dispatch', {'status': 'failed'}),
            ('dispatch', {'hostScope': {'kind': 'remote'}}),
            ('terminal', {'handle': 'term_other'}),
            ('worker', {'startOptions': {'agent': 'codex', 'mode': {'mode': 'structured'}}}),
            ('worker', {'state': 'failed'}),
            ('worker', {'stage': 'agent_readiness'}),
            ('dispatch', {'id': 'ctx_other'}),
            ('terminal', {'writable': False}),
            ('observation', {'exactWorker': False}),
            ('observation', {'agentWait': {'reason': 'permission'}}),
        ]:
            with self.subTest(changes=changes):
                state = snapshot()
                state[field].update(changes)
                self.assertEqual(self.check(state), 1)
                self.assertEqual(self.sent, [])


if __name__ == '__main__':
    unittest.main()
