-- 0009：测试账号密码哈希改为快速 salted SHA-256。
-- 线上 Worker 的 PBKDF2 在测试环境出现校验失败；测试账号密码仍为 24 位随机，熵足够。
UPDATE users SET password_hash = 'sha256$d2222044f8b1db5ae1066b963acb821d$b15fba8ea983d6ec82fd9a144403af692c41c36f753ed483ced055ca50cf4fd5' WHERE edu_email = 't-phszxx9h963jtd9n@chuandeng.test';
UPDATE users SET password_hash = 'sha256$c4bba61b43f59e43fb1da31ed6fde0a7$eb0c2337b2f617960adb0670998b5bd949416c76e4efc801b1ac5f003c5bc947' WHERE edu_email = 't-hewu88mw8e274n6h@chuandeng.test';
UPDATE users SET password_hash = 'sha256$5207c248c5ac27ad465fe94d437a36a0$3098660c176d31d1dd380dfa240b4d14a14c418e68177db07cb3edacf622cefe' WHERE edu_email = 't-rcvudqmeyn7kwwq7@chuandeng.test';
UPDATE users SET password_hash = 'sha256$6632157b0407985c7da8146e5a014d54$705372c59b2922c25906af66abd3054793802bb5431d9c319237232fef0c066c' WHERE edu_email = 't-ftauzzsdzwdxy294@chuandeng.test';
