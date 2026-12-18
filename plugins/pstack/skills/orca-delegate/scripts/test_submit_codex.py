import io
import json
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from submit_codex import main


def snapshot(activity=None):
    return {
        'dispatch': {'id': 'ctx_a', 'assigneeHandle': 'term_b', 'status': 'pending',
                     'hostScope': {'kind': 'local'}, 'capabilityRevokedAt': None},
        'worker': {'dispatchId': 'ctx_a', 'agentTerminalHandle': 'term_b',
                   'state': 'start_unknown', 'stage': 'turn_start_unobserved',
                   'startOptions': {'agent': 'codex', 'mode': {'mode': 'terminal'}}},
        'terminal': {'handle': 'term_b', 'connected': True, 'writable': True},
        'projection': {'stage': {'activity': activity}},
        'observation': {'exactWorker': True, 'agentWait': None},
    }


class SubmissionTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.args = ['orca-dev', 'ctx_a', 'term_b', directory.name]
        self.sent = []
        self.errors = io.StringIO()
        self.enter = ['orca-dev', 'terminal', 'send', '--terminal', 'term_b',
                      '--text', '', '--enter', '--json']

    def check(self, *states, accepted=True, after_enter=None):
        remaining = iter(states)

        def run(command, **kwargs):
            if command == self.enter:
                self.sent.append(command)
                result = {'accepted': accepted}
            else:
                self.assertEqual(command, ['orca-dev', 'orchestration', 'worker-show',
                                           '--dispatch', 'ctx_a', '--full', '--json'])
                result = after_enter if self.sent and after_enter else next(remaining, states[-1])
            return subprocess.CompletedProcess(command, 0, json.dumps({'ok': True, 'result': result}))

        with patch('subprocess.run', run), patch('time.sleep'), patch('sys.stderr', self.errors):
            return main(self.args)

    def test_slow_turn_needs_no_enter(self):
        self.assertEqual(self.check(snapshot(), snapshot('working')), 0)
        self.assertEqual(self.sent, [])

    def test_ready_or_completed_needs_no_enter(self):
        ready = snapshot()
        ready['worker']['state'] = 'ready'
        done = snapshot()
        done['dispatch']['status'] = 'completed'
        self.assertEqual(self.check(ready), 0)
        self.assertEqual(self.check(done), 0)
        self.assertEqual(self.sent, [])

    def test_stalled_then_working(self):
        idle = snapshot()
        idle['worker']['stage'] = 'input_accepted'
        self.assertEqual(self.check(idle, after_enter=snapshot('working')), 0)
        self.assertEqual(self.sent, [self.enter])

    def test_still_idle_and_retry(self):
        self.assertEqual(self.check(snapshot()), 1)
        self.assertIn('ctx_a', self.errors.getvalue())
        self.assertIn('term_b', self.errors.getvalue())
        self.assertEqual(self.check(snapshot()), 1)
        self.assertEqual(self.sent, [self.enter])

    def test_refused_enter_is_final(self):
        self.assertEqual(self.check(snapshot(), accepted=False), 1)
        self.assertEqual(self.sent, [self.enter])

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
