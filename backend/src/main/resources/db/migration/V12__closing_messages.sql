-- Sprint 5: closing the books.
INSERT INTO error_messages (error_code, message) VALUES
    ('CLS_001', 'Add an Income Summary account to the chart of accounts before closing.'),
    ('CLS_002', 'Add a Retained Earnings account to the chart of accounts before closing.'),
    ('CLS_003', 'There is nothing to close: revenue, expense and dividend accounts have zero balances as of {date}.'),
    ('CLS_004', 'Journal entries dated on or before {date} are still waiting for approval. Approve or reject them before closing.'),
    ('CLS_005', 'A closing entry is already waiting for approval.'),
    ('CLS_006', 'The books are already closed through {date}. Choose a later date.');

UPDATE error_messages
SET message = 'Statement type must be trial-balance, post-closing-trial-balance, income-statement, balance-sheet, or retained-earnings.'
WHERE error_code = 'STM_003';
