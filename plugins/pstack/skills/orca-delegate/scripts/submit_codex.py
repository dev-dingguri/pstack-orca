import json
from pathlib import Path
import subprocess
import sys
import time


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
            or 'agentWait' not in observation or observation['agentWait'] is not None):
        raise ValueError('Cannot confirm a local Codex terminal safe for submission')
    return False


def main(args):
    executable, dispatch, handle, directory = args
    try:
        for attempt in range(2):
            for poll in range(3):
                if poll:
                    time.sleep(1)
                result = orca(executable, 'orchestration', 'worker-show', '--dispatch', dispatch, '--full')
                if started(result, dispatch, handle):
                    return 0
            if attempt == 0:
                (Path(directory) / f'codex-enter-{dispatch}.claim').touch(exist_ok=False)
                sent = orca(executable, 'terminal', 'send', '--terminal', handle, '--text', '', '--enter')
                if sent['send']['accepted'] is not True:
                    raise ValueError('Orca refused Enter')
        raise ValueError('No turn observed after Enter')
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError) as error:
        print(f'Codex submission failed for {dispatch} {handle}: {error}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
