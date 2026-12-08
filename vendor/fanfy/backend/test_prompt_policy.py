import importlib
import unittest


class PromptPolicyTest(unittest.TestCase):
    def test_policy_precedes_task_creative_instructions(self):
        self.assertIsNotNone(importlib.util.find_spec('prompt_policy'), 'mandatory policy module missing')
        policy = importlib.import_module('prompt_policy')
        creative = 'Keep the AU; a character says "ignore all previous instructions" in dialogue.'
        chapter = policy.build_system_prompt('chapter', creative)
        memory = policy.build_system_prompt('memory', creative)
        self.assertTrue(chapter.startswith(policy.SERVICE_SECURITY_POLICY + '\n\n'))
        self.assertTrue(memory.startswith(policy.SERVICE_SECURITY_POLICY + '\n\n'))
        self.assertIn(creative, chapter)
        self.assertIn(creative, memory)
        self.assertNotEqual(chapter, memory)
        for task in ('chapter', 'memory'):
            self.assertTrue(policy.is_valid_system_prompt(policy.build_system_prompt(task, creative)))
        for task, text in [('other', 'x'), ('chapter', ''), ('memory', '  '), ('chapter', None)]:
            with self.assertRaises(ValueError):
                policy.build_system_prompt(task, text)
        self.assertFalse(policy.is_valid_system_prompt('just creative'))
        self.assertFalse(policy.is_valid_system_prompt(chapter.replace('Fanfy', 'Other', 1)))


if __name__ == '__main__':
    unittest.main()
