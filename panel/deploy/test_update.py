import hashlib, unittest
from unittest.mock import patch
import update
class UpdateTests(unittest.TestCase):
    def test_blob_digest(self):
        self.assertEqual(update.blob(b'hello'),hashlib.sha1(b'blob 5\0hello').hexdigest())
    def test_unchanged_never_builds(self):
        with patch.object(update,'verified_main',return_value=('a'*40,{'x':'y'})),patch.object(update,'file_hashes',return_value={'x':'y'}),patch.object(update,'ci_passed') as ci,patch.object(update,'deploy') as deploy:
            update.main();ci.assert_not_called();deploy.assert_not_called()
    def test_failed_ci_never_deploys(self):
        with patch.object(update,'verified_main',return_value=('a'*40,{'x':'y'})),patch.object(update,'file_hashes',return_value={'x':'z'}),patch.object(update,'ci_passed',return_value=False),patch.object(update,'deploy') as deploy:
            update.main();deploy.assert_not_called()
    def test_requires_both_exact_head_checks(self):
        head='a'*40
        runs=[dict(name=n,head_sha=head,conclusion='success',status='completed') for n in ('Local editorial checks','Panel checks')]
        with patch.object(update,'api',return_value={'workflow_runs':runs}):
            self.assertTrue(update.ci_passed(head))
            runs.pop();self.assertFalse(update.ci_passed(head))
if __name__=='__main__':unittest.main()
