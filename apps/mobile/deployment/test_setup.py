import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('mobile_setup', Path(__file__).with_name('setup.py'))
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)


class SetupTests(unittest.TestCase):
    def test_testflight_requires_explicit_shared_pilot(self):
        base = {'action': 'check', 'commit': 'a' * 40, 'testflight_pilot': True}
        with self.assertRaises(ValueError):
            setup.validate(base)
        setup.validate(dict(base, shared_database_pilot_ack=True, test_user_email='pilot@example.org'))
        for value in ['true', 1, None]:
            with self.assertRaises(ValueError):
                setup.validate(dict(base, shared_database_pilot_ack=True, test_user_email='pilot@example.org', testflight_pilot=value))

    def test_testflight_configuration_preserves_single_user_and_delivery_off(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(setup, 'ROOT', Path(directory)):
            user = '00000000-0000-4000-8000-000000000001'
            setup.configure({'testflight_pilot': True, 'shared_database_pilot_ack': True,
                'test_user_ids': user, '_shared_user_id': user, '_shared_database_name': 'shared',
                'key_id': 'ABCDEFGHIJ', 'team_id': 'ABCDEFGHIJ',
                'private_key': '-----BEGIN PRIVATE KEY-----\nfixture\n-----END PRIVATE KEY-----'})
            values = setup.read_selected_environment(setup.ROOT / '.env.mobile-acc', setup.MOBILE_KEYS)
            self.assertEqual(values['MOBILE_APNS_ALLOW_PRODUCTION'], 'true')
            self.assertEqual(values['MOBILE_NOTIFICATION_TESTFLIGHT_PILOT'], 'true')
            self.assertEqual(values['MOBILE_NOTIFICATION_ALLOWED_USER_IDS'], user)
            self.assertEqual(values['MOBILE_NOTIFICATION_SHARED_DB_USER_ID'], user)
            self.assertEqual(values['MOBILE_NOTIFICATIONS_ENABLED'], 'false')

    def test_only_fixed_actions_and_commits(self):
        for action in setup.ACTIONS:
            value = {'action': action, 'commit': 'a' * 40, 'confirm_isolation': True}
            if action == 'configure':
                value.update(key_id='ABCDEFGHIJ', team_id='ABCDEFGHIJ', private_key='-----BEGIN PRIVATE KEY-----fixture-----END PRIVATE KEY-----')
            setup.validate(value)
        for value in [{'action': 'shell', 'commit': 'a' * 40}, {'action': 'check', 'commit': 'x;id'}, {'action': 'migrate', 'commit': 'a' * 40}, {'action': 'start', 'commit': 'a' * 40}, {'action': 'test', 'commit': 'a' * 40}]:
            with self.assertRaises(ValueError):
                setup.validate(value)

    def test_configure_stays_disabled_and_restricts_file(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(setup, 'ROOT', Path('/unused')):
            setup.ROOT = Path(directory)
            payload = {'action': 'configure', 'commit': 'a' * 40, 'key_id': 'ABCDEFGHIJ', 'team_id': 'ABCDEFGHIJ', 'private_key': '-----BEGIN PRIVATE KEY-----\nfixture\n-----END PRIVATE KEY-----', 'test_user_ids': ''}
            setup.validate(payload)
            setup.configure(payload)
            target = setup.ROOT / '.env.mobile-acc'
            content = target.read_text()
            self.assertEqual(target.stat().st_mode & 0o777, 0o600)
            self.assertIn('MOBILE_NOTIFICATIONS_ENABLED=false\n', content)
            self.assertIn('MOBILE_APNS_ALLOW_PRODUCTION=false\n', content)
            self.assertIn('MOBILE_NOTIFICATION_ALLOWED_USER_IDS=\n', content)
            self.assertFalse((setup.ROOT / '.env.mobile-acc.setup-tmp').exists())
            for users in ['*', 'a;id', '00000000-0000-0000-0000-000000000001,not-a-user']:
                with self.assertRaises(ValueError):
                    setup.validate(dict(payload, test_user_ids=users))

    def test_quoted_database_configuration_is_private_and_removed(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            root.joinpath('.env.acc').write_text('DB_NAME="acceptance"\nDB_USER="worker"\nDB_PASSWORD="literal$and`characters`\\keep"\nUNRELATED_SECRET=not-copied\n')
            root.joinpath('.env.mobile-acc').write_text('APNS_PRIVATE_KEY=escaped\\nkey\nDB_PASSWORD=must-not-override\n')
            temporary = None
            with self.assertRaises(RuntimeError):
                with setup.normalized_environment(root) as filename:
                    temporary = Path(filename)
                    content = temporary.read_text()
                    self.assertEqual(temporary.stat().st_mode & 0o777, 0o600)
                    self.assertIn('DB_NAME=acceptance\nDB_USER=worker\n', content)
                    self.assertIn('DB_PASSWORD=literal$and`characters`\\keep\n', content)
                    self.assertNotIn('not-copied', content)
                    self.assertNotIn('must-not-override', content)
                    self.assertIn('APNS_PRIVATE_KEY=escaped\\nkey\n', content)
                    raise RuntimeError('fixture')
            self.assertFalse(temporary.exists())

    def test_database_name_parser_never_executes_environment(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / '.env.prod'
            target.write_text('PASSWORD=secret-never-used\nDB_NAME="production"\nOTHER=$(touch /tmp/never-run)\n')
            self.assertEqual(setup.database_name(target), 'production')
            target.write_text('DB_NAME=$(touch /tmp/never-run)\n')
            with self.assertRaises(ValueError):
                setup.database_name(target)

    def test_shared_database_blocks_migration_and_worker_start(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(setup, 'ROOT', Path(directory)), patch.object(setup, 'run') as run:
            (setup.ROOT / 'mobile-setup' / ('a' * 40)).mkdir(parents=True)
            for filename in ['.env.acc', '.env.prod']:
                (setup.ROOT / filename).write_text('DB_NAME=shared\n')
            for action in ['migrate', 'start', 'test']:
                with self.assertRaises(ValueError):
                    setup.main({'action': action, 'commit': 'a' * 40, 'confirm_isolation': True})
            # Only building the isolated image was allowed; no query, migration or run.
            self.assertTrue(all(call.args[0][:2] == ['docker', 'build'] for call in run.call_args_list))

    def test_shared_check_only_runs_read_only_doctor(self):
        import subprocess
        with tempfile.TemporaryDirectory() as directory, patch.object(setup, 'ROOT', Path(directory)), patch.object(setup, 'run') as run, patch.object(setup.subprocess, 'run') as process:
            (setup.ROOT / 'mobile-setup' / ('a' * 40)).mkdir(parents=True)
            for filename in ['.env.acc', '.env.prod']:
                (setup.ROOT / filename).write_text('DB_NAME=shared\n')
            process.return_value = subprocess.CompletedProcess([], 1, b'FAIL database is shared\nPASS required table mobile_devices\n', b'')
            with self.assertRaisesRegex(RuntimeError, 'Shared schema inspected'):
                setup.main({'action': 'check', 'commit': 'a' * 40})
            self.assertEqual(run.call_count, 1)
            self.assertEqual(run.call_args.args[0][:2], ['docker', 'build'])
            self.assertEqual(process.call_count, 1)
            self.assertEqual(process.call_args.args[0][-3:], ['node', 'src/readiness.mjs', '--database'])

    def test_only_one_exact_email_is_resolved_with_bound_query(self):
        source = Path(__file__).with_name('setup.py').read_text()
        self.assertIn("WHERE lower(email)=lower($1) AND status='active' LIMIT 2", source)
        self.assertIn('BEGIN READ ONLY', source)
        self.assertIn("payload = dict(payload, test_user_ids=resolved)", source)
        payload = {'action':'configure','commit':'a'*40,'key_id':'ABCDEFGHIJ','team_id':'ABCDEFGHIJ','private_key':'-----BEGIN PRIVATE KEY-----fixture-----END PRIVATE KEY-----','test_user_ids':'','test_user_email':'member@example.test'}
        setup.validate(payload)
        for patch in [{'test_user_email':'x@example.test; echo bad'}, {'test_user_ids':'00000000-0000-0000-0000-000000000001'}]:
            with self.assertRaises(ValueError): setup.validate(dict(payload,**patch))

    def test_setup_workflow_has_acceptance_and_dispatch_guards(self):
        repository = Path(__file__).resolve().parents[3]
        workflow = (repository / '.github/workflows/mobile-notifications-setup.yml').read_text()
        parent = (repository / '.github/workflows/v7-stack.yml').read_text()
        self.assertIn("github.ref == 'refs/heads/acceptance' && github.event_name == 'workflow_dispatch'", workflow)
        self.assertIn('environment: Acceptance', workflow)
        self.assertNotIn('StrictHostKeyChecking=no', workflow)
        self.assertIn('StrictHostKeyChecking=yes', workflow)
        self.assertIn("inputs.mobile_setup_action == 'none'", parent)
        self.assertIn('uses: ./.github/workflows/mobile-notifications-setup.yml', parent)
        self.assertNotIn('pull_request_target', workflow)


class AndroidFCMSetupTests(unittest.TestCase):
    def test_fcm_settings_are_forwarded_but_test_endpoints_never_are(self):
        self.assertTrue({'MOBILE_FCM_ENABLED', 'FCM_PROJECT_ID', 'FCM_SERVICE_ACCOUNT_JSON', 'FCM_CLIENT_EMAIL', 'FCM_PRIVATE_KEY'} <= setup.MOBILE_KEYS)
        self.assertTrue({'FCM_API_BASE_URL', 'FCM_TOKEN_URL', 'MOBILE_FCM_TEST_ENDPOINTS', 'NODE_ENV'}.isdisjoint(setup.MOBILE_KEYS))
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            root.joinpath('.env.acc').write_text('DB_NAME=acceptance\n')
            root.joinpath('.env.mobile-acc').write_text('MOBILE_FCM_ENABLED=true\nFCM_SERVICE_ACCOUNT_JSON={"type":"service_account","private_key":"-----BEGIN PRIVATE KEY-----\\nx\\n-----END PRIVATE KEY-----\\n"}\nFCM_API_BASE_URL=http://127.0.0.1:9099\nMOBILE_FCM_TEST_ENDPOINTS=true\n')
            with setup.normalized_environment(root) as filename:
                content = Path(filename).read_text()
            self.assertIn('MOBILE_FCM_ENABLED=true\n', content)
            self.assertIn('FCM_SERVICE_ACCOUNT_JSON={"type":"service_account","private_key":"-----BEGIN PRIVATE KEY-----\\nx\\n-----END PRIVATE KEY-----\\n"}\n', content)
            self.assertNotIn('FCM_API_BASE_URL', content)
            self.assertNotIn('MOBILE_FCM_TEST_ENDPOINTS', content)

    def test_configure_keeps_fcm_off_by_default_and_preserves_provisioned_credentials(self):
        payload = {'action': 'configure', 'commit': 'a' * 40, 'key_id': 'ABCDEFGHIJ', 'team_id': 'ABCDEFGHIJ', 'private_key': '-----BEGIN PRIVATE KEY-----\nfixture\n-----END PRIVATE KEY-----', 'test_user_ids': ''}
        with tempfile.TemporaryDirectory() as directory, patch.object(setup, 'ROOT', Path(directory)):
            setup.configure(payload)
            values = setup.read_selected_environment(setup.ROOT / '.env.mobile-acc', setup.MOBILE_KEYS)
            self.assertEqual(values['MOBILE_FCM_ENABLED'], 'false')
            self.assertNotIn('FCM_PROJECT_ID', values)
            (setup.ROOT / '.env.mobile-acc').write_text('MOBILE_FCM_ENABLED=true\nFCM_PROJECT_ID=salve-mundi-acc\nFCM_CLIENT_EMAIL=push@salve-mundi-acc.iam.gserviceaccount.com\nFCM_PRIVATE_KEY=escaped\\nkey\nFCM_API_BASE_URL=http://127.0.0.1:1\n')
            setup.configure(payload)
            target = setup.ROOT / '.env.mobile-acc'
            values = setup.read_selected_environment(target, setup.MOBILE_KEYS)
            self.assertEqual(target.stat().st_mode & 0o777, 0o600)
            self.assertEqual(values['MOBILE_FCM_ENABLED'], 'true')
            self.assertEqual(values['FCM_PROJECT_ID'], 'salve-mundi-acc')
            self.assertEqual(values['FCM_PRIVATE_KEY'], 'escaped\\nkey')
            self.assertEqual(values['MOBILE_NOTIFICATIONS_ENABLED'], 'false')
            self.assertNotIn('FCM_API_BASE_URL', target.read_text())

    def test_migrate_applies_base_then_android_migration_from_reviewed_source(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(setup, 'ROOT', Path(directory)), patch.object(setup, 'run', return_value=b'') as run:
            root = setup.ROOT
            root.joinpath('.env.acc').write_text('DB_NAME=acceptance\n')
            root.joinpath('.env.prod').write_text('DB_NAME=production\n')
            scope = root / 'scope'
            for relative in setup.MIGRATIONS:
                (scope / relative).parent.mkdir(parents=True, exist_ok=True)
                (scope / relative).write_bytes(relative.encode())
            setup.execute({'action': 'migrate', 'commit': 'a' * 40, 'confirm_isolation': True}, scope, 'image', str(root / 'env'))
            inputs = [call.kwargs.get('input') for call in run.call_args_list if call.kwargs.get('input')]
            self.assertEqual(inputs, [b'packages/db/drizzle/mobile_notifications.sql', b'packages/db/drizzle/mobile_notifications_android.sql'])
        repository = Path(__file__).resolve().parents[3]
        migration = (repository / 'packages/db/drizzle/mobile_notifications_android.sql').read_text()
        self.assertIn("ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT 'ios'", migration)
        self.assertNotRegex(migration, r'(?i)\bDROP\s+(TABLE|COLUMN)\b|\bDELETE\b|\bTRUNCATE\b|\bUPDATE\b')


class SharedPilotTests(unittest.TestCase):
    user = '00000000-0000-0000-0000-000000000001'

    def payload(self, action='check'):
        return {'action':action,'commit':'a'*40,'shared_database_pilot_ack':True,'test_user_email':'approved@example.test','test_user_ids':'','key_id':'ABCDEFGHIJ','team_id':'ABCDEFGHIJ','private_key':'-----BEGIN PRIVATE KEY-----\nfixture\n-----END PRIVATE KEY-----'}

    def test_pilot_forbids_migration_false_isolation_and_other_recipients(self):
        for patch in [{'action':'migrate'}, {'confirm_isolation':True}, {'test_user_email':''}, {'test_user_ids':self.user}]:
            with self.assertRaises(ValueError): setup.validate(dict(self.payload(),**patch))
        for action in ['check','configure','start','test']:
            setup.validate(self.payload(action))

    def test_shared_configuration_persists_only_bound_single_account_and_stays_disabled(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(setup,'ROOT',Path(directory)):
            payload=dict(self.payload('configure'),test_user_ids=self.user,_shared_user_id=self.user,_shared_database_name='shared')
            setup.configure(payload)
            values=setup.read_selected_environment(setup.ROOT/'.env.mobile-acc',setup.MOBILE_KEYS)
            self.assertEqual(values['MOBILE_NOTIFICATIONS_ENABLED'],'false')
            self.assertEqual(values['MOBILE_APNS_ALLOW_PRODUCTION'],'false')
            self.assertEqual(values['MOBILE_NOTIFICATION_SHARED_DB_PILOT'],'true')
            self.assertEqual(values['MOBILE_NOTIFICATION_SHARED_DB_USER_ID'],self.user)
            self.assertEqual(values['MOBILE_NOTIFICATION_ALLOWED_USER_IDS'],self.user)
            self.assertEqual(values['MOBILE_NOTIFICATION_SHARED_DB_EXPECTED_NAME'],'shared')

    def test_shared_check_revalidates_approved_account_and_never_starts_worker(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(setup,'ROOT',Path(directory)):
            root=setup.ROOT
            root.joinpath('.env.acc').write_text('DB_NAME=shared\n')
            root.joinpath('.env.prod').write_text('DB_NAME=shared\n')
            environment=root/'normalized.env'
            environment.write_text('MOBILE_NOTIFICATION_SHARED_DB_PILOT=true\nMOBILE_NOTIFICATION_SHARED_DB_USER_ID='+self.user+'\nMOBILE_NOTIFICATION_ALLOWED_USER_IDS='+self.user+'\nMOBILE_NOTIFICATION_SHARED_DB_EXPECTED_NAME=shared\nMOBILE_APNS_ALLOW_PRODUCTION=false\n')
            def command_result(command,**kwargs):
                if any('SELECT id::text' in part for part in command):return ('{"id":"'+self.user+'"}').encode()
                return b''
            with patch.object(setup,'run',side_effect=command_result) as run, patch.object(setup.subprocess,'run',return_value=type('Result',(),{'returncode':0,'stdout':b'PASS fixture','stderr':b''})()):
                setup.execute(self.payload(),root,'image',str(environment))
                self.assertFalse(any('src/server.mjs' in call.args[0] or '--detach' in call.args[0] or 'rm' in call.args[0] for call in run.call_args_list))
                self.assertTrue(any('SELECT id::text' in part for call in run.call_args_list for part in call.args[0]))
                environment.write_text(environment.read_text().replace('MOBILE_NOTIFICATION_ALLOWED_USER_IDS='+self.user,'MOBILE_NOTIFICATION_ALLOWED_USER_IDS=00000000-0000-0000-0000-000000000002'))
                with self.assertRaises(ValueError):setup.execute(self.payload(),root,'image',str(environment))


    def test_persisted_flag_never_bypasses_fresh_dispatch_ack(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(setup,'ROOT',Path(directory)), patch.object(setup,'run') as run:
            root=setup.ROOT
            root.joinpath('mobile-setup','a'*40).mkdir(parents=True)
            root.joinpath('.env.acc').write_text('DB_NAME=shared\n')
            root.joinpath('.env.prod').write_text('DB_NAME=shared\n')
            root.joinpath('.env.mobile-acc').write_text('MOBILE_NOTIFICATION_SHARED_DB_PILOT=true\nMOBILE_NOTIFICATION_SHARED_DB_USER_ID='+self.user+'\nMOBILE_NOTIFICATION_ALLOWED_USER_IDS='+self.user+'\nMOBILE_NOTIFICATION_SHARED_DB_EXPECTED_NAME=shared\nMOBILE_APNS_ALLOW_PRODUCTION=false\n')
            for action in ['configure','start','test']:
                payload=dict(self.payload(action),shared_database_pilot_ack=False,confirm_isolation=True)
                with self.assertRaises(ValueError): setup.main(payload)
            self.assertTrue(all(call.args[0][:2]==['docker','build'] for call in run.call_args_list))

    def test_shared_action_rejects_stale_database_anchor_and_account(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(setup,'ROOT',Path(directory)):
            root=setup.ROOT
            root.joinpath('.env.acc').write_text('DB_NAME=shared\n')
            root.joinpath('.env.prod').write_text('DB_NAME=shared\n')
            environment=root/'normalized.env'
            baseline={'MOBILE_NOTIFICATION_SHARED_DB_PILOT':'true','MOBILE_NOTIFICATION_SHARED_DB_USER_ID':self.user,'MOBILE_NOTIFICATION_ALLOWED_USER_IDS':self.user,'MOBILE_NOTIFICATION_SHARED_DB_EXPECTED_NAME':'shared','MOBILE_APNS_ALLOW_PRODUCTION':'false'}
            def command_result(command,**kwargs):
                if any('SELECT id::text' in part for part in command):return ('{"id":"'+self.user+'"}').encode()
                return b''
            for patch_value in [{'MOBILE_NOTIFICATION_SHARED_DB_EXPECTED_NAME':'wrong'}, {'MOBILE_NOTIFICATION_SHARED_DB_USER_ID':'00000000-0000-0000-0000-000000000002'}, {'MOBILE_APNS_ALLOW_PRODUCTION':'true'}, {'MOBILE_NOTIFICATION_SHARED_DB_PILOT':'false'}]:
                values=dict(baseline,**patch_value)
                environment.write_text(''.join(key+'='+value+'\n' for key,value in values.items()))
                with patch.object(setup,'run',side_effect=command_result), patch.object(setup.subprocess,'run') as doctor:
                    with self.assertRaises(ValueError):setup.execute(self.payload('start'),root,'image',str(environment))
                    doctor.assert_not_called()

    def test_workflow_pilot_email_is_secret_only_and_ack_defaults_false(self):
        repository=Path(__file__).resolve().parents[3]
        workflow=(repository/'.github/workflows/mobile-notifications-setup.yml').read_text()
        caller=(repository/'.github/workflows/v7-stack.yml').read_text()
        self.assertIn('TEST_USER_EMAIL: ${{ secrets.MOBILE_NOTIFICATION_TEST_EMAIL }}',workflow)
        self.assertNotIn('inputs.test_user_email',workflow)
        self.assertIn("assert not os.environ['TEST_USER_IDS'].strip()",workflow)
        self.assertIn("assert os.environ['SETUP_ACTION'] != 'migrate'",workflow)
        self.assertIn('shared_database_pilot_ack:\n        type: boolean\n        default: false',workflow)
        self.assertIn('default: false',caller.split('mobile_shared_database_pilot_ack:',1)[1].split('mobile_test_user_ids:',1)[0])


if __name__ == '__main__':
    unittest.main()
