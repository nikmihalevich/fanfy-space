import json, os, tempfile, unittest, uuid
from pathlib import Path
import server, generation as g

class DesktopCases(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup);server.DB=Path(d.name)/'test.sqlite';os.environ['FANFY_GENERATION']='writer';server.initialize();x=server.connect();self.c=x.__enter__();self.addCleanup(x.__exit__,None,None,None)
        self.c.execute("insert into stories(title,language,fandom,world,characters,tags,favorite) values('card','ru','','','[]','[]',0)");self.c.execute("insert into chapters(story_id,title,body,prompt) values(1,'manual','unshared','')");self.r={'title':'Test','prompt':'Write a letter.','requestId':str(uuid.uuid4())}
    def enqueue(self,r):
        self.c.execute('BEGIN IMMEDIATE')
        try:out=g.enqueue(self.c,1,r);self.c.commit();return out
        except: self.c.rollback();raise
    def test_offline(self):
        self.assertFalse(g.status(self.c,1)[1]['available']);self.assertEqual(self.enqueue(self.r)[0],503)
    def test_online_and_repeat(self):
        g.heartbeat(self.c);self.assertFalse(g.status(self.c,1)[1]['available']);self.assertEqual(self.enqueue(self.r)[0],202);self.assertEqual(self.enqueue(self.r)[0],200);j=g.claim(self.c,'writer');self.assertIn('unshared',j['snapshot']);g.finish(self.c,j,'new text');self.assertEqual(self.enqueue(self.r)[1]['state'],'done');self.assertEqual(self.enqueue(dict(self.r,requestId=str(uuid.uuid4())))[0],202)
    def test_disconnect(self):
        g.heartbeat(self.c);self.enqueue(self.r);g.claim(self.c,'writer');g.recover(self.c,'writer');g.heartbeat(self.c,False);self.assertFalse(g.status(self.c,1)[1]['available']);self.assertEqual(self.enqueue(self.r)[1]['state'],'uncertain');self.assertIsNone(g.claim(self.c,'writer'));self.assertEqual(self.c.execute('select count(*) from chapters').fetchone()[0],1)
    def test_quota(self):
        g.heartbeat(self.c);self.c.executemany("insert into generation_successes(job_id,owner_hash,day) values(?, '', date('now'))", [(i,) for i in range(30)]);self.assertFalse(g.status(self.c,1)[1]['available']);self.assertEqual(self.enqueue(self.r)[0],429)
if __name__=='__main__':unittest.main()
