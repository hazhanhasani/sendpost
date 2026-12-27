import unittest
from pathlib import Path
from html.parser import HTMLParser
class Navigation(HTMLParser):
 def __init__(self):
  super().__init__();self.links=[]
 def handle_starttag(self,tag,attrs):
  if tag=='a':self.links.append(dict(attrs))
class SubscriptionLink(unittest.TestCase):
 def test_owner_panel_has_real_subscription_navigation(self):
  base=Path(__file__).parent
  parser=Navigation();parser.feed((base/'index.html').read_text())
  self.assertTrue(any(x.get('href')=='/subscription/' and 'subscription-nav' in x.get('class','').split() for x in parser.links))
  self.assertIn("querySelectorAll('button[data-view]')",(base/'app.js').read_text())
