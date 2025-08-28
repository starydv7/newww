const fs = require('fs');
const path = require('path');
const database = require('../../config/database');
const logger = require('../../utils/logger');

class MigrationRunner {
  constructor() {
    this.migrationsDir = path.join(__dirname, 'migrations');
    this.migrationsTable = 'schema_migrations';
  }

  async initialize() {
    try {
      // Create migrations table if it doesn't exist
      const createMigrationsTable = `
        CREATE TABLE IF NOT EXISTS ${this.migrationsTable} (
          id SERIAL PRIMARY KEY,
          version VARCHAR(255) UNIQUE NOT NULL,
          name VARCHAR(255) NOT NULL,
          executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `;
      
      await database.query(createMigrationsTable);
      logger.info('Migrations table initialized');
    } catch (error) {
      logger.error('Failed to initialize migrations table:', error);
      throw error;
    }
  }

  async getMigrationFiles() {
    try {
      const files = fs.readdirSync(this.migrationsDir)
        .filter(file => file.endsWith('.sql'))
        .sort(); // Sort to ensure order
      
      return files;
    } catch (error) {
      logger.error('Failed to read migration files:', error);
      throw error;
    }
  }

  async getExecutedMigrations() {
    try {
      const result = await database.query(
        `SELECT version FROM ${this.migrationsTable} ORDER BY id`
      );
      return result.rows.map(row => row.version);
    } catch (error) {
      logger.error('Failed to get executed migrations:', error);
      throw error;
    }
  }

  async executeMigration(fileName, sqlContent) {
    try {
      const version = fileName.replace('.sql', '');
      const name = fileName.replace('.sql', '').replace(/^\d+_/, '');

      logger.info(`Executing migration: ${fileName}`);

      // Execute the SQL
      await database.query(sqlContent);

      // Record the migration
      await database.query(
        `INSERT INTO ${this.migrationsTable} (version, name) VALUES ($1, $2)`,
        [version, name]
      );

      logger.info(`Migration ${fileName} executed successfully`);
    } catch (error) {
      logger.error(`Failed to execute migration ${fileName}:`, error);
      throw error;
    }
  }

  async runMigrations() {
    try {
      logger.info('Starting database migrations...');

      // Initialize migrations table
      await this.initialize();

      // Get migration files
      const migrationFiles = await this.getMigrationFiles();
      const executedMigrations = await this.getExecutedMigrations();

      // Find pending migrations
      const pendingMigrations = migrationFiles.filter(
        file => !executedMigrations.includes(file.replace('.sql', ''))
      );

      if (pendingMigrations.length === 0) {
        logger.info('No pending migrations found');
        return;
      }

      logger.info(`Found ${pendingMigrations.length} pending migrations`);

      // Execute pending migrations
      for (const fileName of pendingMigrations) {
        const filePath = path.join(this.migrationsDir, fileName);
        const sqlContent = fs.readFileSync(filePath, 'utf8');
        
        await this.executeMigration(fileName, sqlContent);
      }

      logger.info('All migrations completed successfully');

    } catch (error) {
      logger.error('Migration failed:', error);
      throw error;
    }
  }

  async rollbackMigration(version) {
    try {
      logger.info(`Rolling back migration: ${version}`);

      // Check if migration exists
      const result = await database.query(
        `SELECT name FROM ${this.migrationsTable} WHERE version = $1`,
        [version]
      );

      if (result.rows.length === 0) {
        throw new Error(`Migration ${version} not found`);
      }

      // Remove from migrations table
      await database.query(
        `DELETE FROM ${this.migrationsTable} WHERE version = $1`,
        [version]
      );

      logger.info(`Migration ${version} rolled back successfully`);

    } catch (error) {
      logger.error(`Failed to rollback migration ${version}:`, error);
      throw error;
    }
  }

  async listMigrations() {
    try {
      const result = await database.query(
        `SELECT version, name, executed_at FROM ${this.migrationsTable} ORDER BY id`
      );

      logger.info('Executed migrations:');
      result.rows.forEach(row => {
        logger.info(`  ${row.version} - ${row.name} (${row.executed_at})`);
      });

    } catch (error) {
      logger.error('Failed to list migrations:', error);
      throw error;
    }
  }
}

// CLI interface
async function main() {
  const runner = new MigrationRunner();
  const command = process.argv[2];

  try {
    switch (command) {
      case 'run':
        await runner.runMigrations();
        break;
      
      case 'rollback':
        const version = process.argv[3];
        if (!version) {
          logger.error('Please provide a migration version to rollback');
          process.exit(1);
        }
        await runner.rollbackMigration(version);
        break;
      
      case 'list':
        await runner.listMigrations();
        break;
      
      default:
        logger.info('Usage:');
        logger.info('  node run-migrations.js run      - Run pending migrations');
        logger.info('  node run-migrations.js rollback <version> - Rollback a migration');
        logger.info('  node run-migrations.js list     - List executed migrations');
        break;
    }
  } catch (error) {
    logger.error('Migration command failed:', error);
    process.exit(1);
  } finally {
    await database.close();
  }
}

// Run if called directly
if (require.main === module) {
  main();
}

module.exports = MigrationRunner; 