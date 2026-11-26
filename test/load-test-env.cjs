const dotenv = require('dotenv');

const result = dotenv.config({
  path: '.env.test',
  override: true,
});

if (result.error) {
  throw new Error('Unable to load .env.test');
}

if (process.env.NODE_ENV !== 'test') {
  throw new Error('NODE_ENV must be test');
}