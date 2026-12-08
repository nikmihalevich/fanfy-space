"""Staged credit ledger; queue supports it but HTTP does not pass accounts yet.

Use only with disposable databases until authentication and integration are complete.
"""


def initialize(db):
    script = '''
        CREATE TABLE IF NOT EXISTS credit_accounts (
            id INTEGER PRIMARY KEY,
            google_sub TEXT NOT NULL UNIQUE
        );
        CREATE TABLE IF NOT EXISTS credit_reservations (
            reference TEXT PRIMARY KEY,
            account_id INTEGER NOT NULL REFERENCES credit_accounts(id),
            state TEXT NOT NULL CHECK(state IN ('held','charged','released'))
        );
        CREATE TABLE IF NOT EXISTS credit_entries (
            id INTEGER PRIMARY KEY,
            account_id INTEGER NOT NULL REFERENCES credit_accounts(id),
            amount INTEGER NOT NULL,
            reason TEXT NOT NULL,
            reference TEXT NOT NULL UNIQUE,
            created_at INTEGER NOT NULL DEFAULT (unixepoch())
        );
    '''
    db.execute('SAVEPOINT credit_initialize')
    try:
        for statement in script.split(';'):
            if statement.strip():
                db.execute(statement)
        db.execute('CREATE INDEX IF NOT EXISTS credit_entries_account_id_id ON credit_entries(account_id,id)')
        db.execute('CREATE INDEX IF NOT EXISTS credit_reservations_account_state ON credit_reservations(account_id,state)')
        db.execute('RELEASE SAVEPOINT credit_initialize')
    except BaseException:
        db.execute('ROLLBACK TO SAVEPOINT credit_initialize')
        db.execute('RELEASE SAVEPOINT credit_initialize')
        raise


def get_or_create(db, google_sub):
    if not isinstance(google_sub, str) or not google_sub or len(google_sub) > 255:
        raise ValueError('Invalid subject')
    db.execute('BEGIN IMMEDIATE')
    try:
        db.execute('INSERT OR IGNORE INTO credit_accounts(google_sub) VALUES(?)', (google_sub,))
        account = db.execute('SELECT id FROM credit_accounts WHERE google_sub=?', (google_sub,)).fetchone()[0]
        db.execute("INSERT OR IGNORE INTO credit_entries(account_id,amount,reason,reference) VALUES(?,10,'welcome',?)", (account, 'welcome:' + str(account)))
        db.commit()
        return account
    except BaseException:
        db.rollback()
        raise


def balance(db, account):
    return db.execute('SELECT COALESCE(SUM(amount),0) FROM credit_entries WHERE account_id=?', (account,)).fetchone()[0]


def available(db, account):
    held = db.execute("SELECT count(*) FROM credit_reservations WHERE account_id=? AND state='held'", (account,)).fetchone()[0]
    return balance(db, account) - held


def reserve_in_transaction(db, account, reference):
    """Reserve inside the caller's BEGIN IMMEDIATE transaction; never commit."""
    if not db.in_transaction:
        raise RuntimeError('Transaction required')
    if not isinstance(reference, str) or not reference:
        raise ValueError('Invalid reference')
    old = db.execute('SELECT account_id,state FROM credit_reservations WHERE reference=?', (reference,)).fetchone()
    if old:
        if old[0] != account:
            raise ValueError('Reference belongs to another account')
        return old[1] in ('held', 'charged')
    if not db.execute('SELECT 1 FROM credit_accounts WHERE id=?', (account,)).fetchone() or available(db, account) < 1:
        return False
    db.execute("INSERT INTO credit_reservations VALUES(?,?,'held')", (reference, account))
    return True


def finish_in_transaction(db, reference, success):
    """Charge/release with the caller's job outcome; never commit independently."""
    if not db.in_transaction:
        raise RuntimeError('Transaction required')
    if type(success) is not bool:
        raise ValueError('Invalid outcome')
    row = db.execute('SELECT account_id,state FROM credit_reservations WHERE reference=?', (reference,)).fetchone()
    if row is None:
        raise ValueError('Unknown reservation')
    account, state = row
    target = 'charged' if success else 'released'
    if state != 'held' and state != target:
        raise ValueError('Conflicting outcome')
    if state == 'held':
        if success:
            db.execute("INSERT INTO credit_entries(account_id,amount,reason,reference) VALUES(?,-1,'chapter',?)", (account, 'charge:' + reference))
        db.execute('UPDATE credit_reservations SET state=? WHERE reference=?', (target, reference))


def reserve(db, account, reference):
    db.execute('BEGIN IMMEDIATE')
    try:
        result = reserve_in_transaction(db, account, reference)
        db.commit()
        return result
    except BaseException:
        db.rollback()
        raise


def finish(db, reference, success):
    db.execute('BEGIN IMMEDIATE')
    try:
        finish_in_transaction(db, reference, success)
        db.commit()
    except BaseException:
        db.rollback()
        raise
