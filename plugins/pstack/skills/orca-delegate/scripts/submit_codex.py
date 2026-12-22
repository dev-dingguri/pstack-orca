import json
from pathlib import Path
import subprocess
import sys
import time

# Generous because a loaded machine delays both Orca's replies and the turn itself.
SETTLE_SECONDS = 5
BEFORE_ENTER_SECONDS = 45
AFTER_ENTER_SECONDS = 45


class Unanswered(ValueError):
    pass


def orca(*args):
    reply = subprocess.run([*args, '--json'], capture_output=True, encoding='utf-8',
                           timeout=15, check=True)
    data = json.loads(reply.stdout)
    if data['ok'] is not True:
        raise ValueError('Orca rejected the request')
    return data['result']


def started(result, dispatch_id, handle):
    dispatch = result['dispatch']
    worker = result['worker']
    if (dispatch['id'] != dispatch_id or worker['dispatchId'] != dispatch_id
            or dispatch['assigneeHandle'] != handle or worker['agentTerminalHandle'] != handle):
        raise ValueError('Dispatch or terminal mismatch')
    if dispatch['status'] == 'completed':
        return True
    if (dispatch['status'] not in ('pending', 'dispatched') or dispatch['capabilityRevokedAt'] is not None
            or worker['state'] == 'failed'):
        raise ValueError('Dispatch is no longer eligible for submission')
    if (worker['state'] == 'ready' or worker['stage'] == 'turn_started'
            or result['projection']['stage'].get('activity') == 'working'):
        return True

    options = worker['startOptions']
    terminal = result['terminal']
    observation = result['observation']
    if (dispatch['status'] != 'pending'
            or worker['stage'] not in ('turn_start_unobserved', 'input_accepted')
            or dispatch['hostScope']['kind'] != 'local' or options['agent'] != 'codex'
            or options['mode']['mode'] != 'terminal' or terminal['handle'] != handle
            or terminal['connected'] is not True or terminal['writable'] is not True
            or observation['exactWorker'] is not True
            or observation.get('agentWait') is not None):
        raise ValueError('Cannot confirm a local Codex terminal safe for submission')
    if 'agentWait' not in observation:
        raise Unanswered('Orca did not say whether the agent is waiting for a human')
    return False


def wait_for_turn(executable, dispatch, handle, idle_seconds, limit_seconds):
    """Return True once a turn started, False when the last reply after idle_seconds shows none."""
    start = time.monotonic()
    while True:
        try:
            result = orca(executable, 'orchestration', 'worker-show', '--dispatch', dispatch, '--full')
            if started(result, dispatch, handle):
                return True
            unanswered = None
        except (subprocess.TimeoutExpired, Unanswered) as error:
            unanswered = error
        elapsed = time.monotonic() - start
        if unanswered is None and elapsed >= idle_seconds:
            return False
        if elapsed >= limit_seconds:
            raise unanswered
        time.sleep(1)


def main(args):
    executable, dispatch, handle, directory = args
    try:
        if wait_for_turn(executable, dispatch, handle, SETTLE_SECONDS, BEFORE_ENTER_SECONDS):
            return 0
        (Path(directory) / f'codex-enter-{dispatch}.claim').touch(exist_ok=False)
        try:
            sent = orca(executable, 'terminal', 'send', '--terminal', handle, '--text', '', '--enter')
            if sent['send']['accepted'] is not True:
                raise ValueError('Orca refused Enter')
        except subprocess.TimeoutExpired:
            pass  # Enter may have arrived, so keep watching and never send a second one.
        if wait_for_turn(executable, dispatch, handle, AFTER_ENTER_SECONDS, AFTER_ENTER_SECONDS):
            return 0
        raise ValueError('No turn observed after Enter')
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError) as error:
        print(f'Codex submission failed for {dispatch} {handle}: {error}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
