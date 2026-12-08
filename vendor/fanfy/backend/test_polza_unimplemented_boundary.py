"""Regression: qualified models require an explicit Polza provider prefix."""
import unittest
import hermes_service_admin as service
from model_selection import valid_model


class PolzaModelSelectionRegression(unittest.TestCase):
    def test_admin_accepts_qualified_model(self):
        self.assertTrue(valid_model('polza/example-provider/example-model'))

    def test_adapter_accepts_qualified_model(self):
        self.assertTrue(service.valid_model('polza/example-provider/example-model'))


if __name__ == '__main__':
    unittest.main()
