-- The owner's month starts on the 10th (3.12.2026: «в моём случае это 10 числа каждого месяца»): set once, unless a
-- start is already chosen. Named by the month it starts in; both are changed in the settings.
INSERT OR IGNORE INTO settings (key, value) VALUES ('period', '{"day":10,"naming":"start"}');
