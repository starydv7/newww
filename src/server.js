require('dotenv').config();
require('express-async-errors');

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const { v4: uuidv4 } = require('uuid');

const database = require('./config/database');
const logger = require('./utils/logger');
const authRoutes = require('./routes/auth');
const surveyRowsRoutes = require('./routes/surveyRows');

// Configuration
const config = {
    port: process.env.PORT || 3000,
    nodeEnv: process.env.NODE_ENV || 'development',
    corsOrigins: process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',') : ['http://localhost:3000'],
    uploadSizeLimit: process.env.UPLOAD_SIZE_LIMIT || '5mb',
    jsonSizeLimit: process.env.JSON_SIZE_LIMIT || '1mb',
    requestTimeout: parseInt(process.env.REQUEST_TIMEOUT) || 30000,
    isProduction: process.env.NODE_ENV === 'production'
};

console.log(`Starting AMR Sense API Server in ${config.nodeEnv} mode...`);

// Create Express app
const app = express();

// Trust proxy for accurate IP addresses behind reverse proxy
app.set('trust proxy', 1);

// Request ID middleware for tracing
app.use((req, res, next) => {
    req.id = uuidv4();
    res.setHeader('X-Request-ID', req.id);
    next();
});

// Security middleware
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            scriptSrc: ["'self'"],
            imgSrc: ["'self'", "data:", "https:"],
        },
    },
    crossOriginEmbedderPolicy: false, // Allow file uploads
}));

// Compression middleware
app.use(compression({
    threshold: 1024, // Only compress responses larger than 1KB
    level: 6 // Compression level (1-9, 6 is good balance)
}));

// CORS configuration
const corsOptions = {
    origin: (origin, callback) => {
        // Allow requests with no origin (mobile apps, etc.)
        if (!origin) return callback(null, true);
        
        if (config.corsOrigins.includes(origin) || !config.isProduction) {
            callback(null, true);
        } else {
            callback(new Error('Not allowed by CORS'));
        }
    },
    credentials: true,
    optionsSuccessStatus: 200,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID']
};

app.use(cors(corsOptions));

// Request logging
if (config.nodeEnv === 'production') {
    app.use(morgan('combined', {
        stream: {
            write: (message) => logger.info(message.trim())
        }
    }));
} else {
    app.use(morgan('dev'));
}

// Rate limiting
const createRateLimit = (windowMs, max, message) => rateLimit({
    windowMs,
    max,
    message: { error: message },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
        logger.warn(`Rate limit exceeded for IP: ${req.ip}`, {
            requestId: req.id,
            ip: req.ip,
            userAgent: req.get('User-Agent')
        });
        res.status(429).json({ error: message });
    }
});

// Apply different rate limits
app.use('/api/', createRateLimit(15 * 60 * 1000, 1000, 'Too many API requests')); // 1000 requests per 15 minutes
app.use('/api/v1/auth/login', createRateLimit(15 * 60 * 1000, 5, 'Too many login attempts')); // 5 login attempts per 15 minutes
app.use('/api/v1/auth/register', createRateLimit(60 * 60 * 1000, 20, 'Too many registration attempts')); // 20 registrations per hour

// Body parsing middleware with size limits
app.use(express.json({ 
    limit: config.jsonSizeLimit,
    verify: (req, res, buf, encoding) => {
        // Store raw body for webhook verification if needed
        req.rawBody = buf;
    }
}));

app.use(express.urlencoded({ 
    extended: true, 
    limit: config.uploadSizeLimit,
    parameterLimit: 1000 // Limit number of parameters
}));

// Request timeout middleware
app.use((req, res, next) => {
    const timeout = setTimeout(() => {
        if (!res.headersSent) {
            logger.error(`Request timeout for ${req.method} ${req.url}`, {
                requestId: req.id,
                ip: req.ip
            });
            res.status(408).json({ 
                error: 'Request timeout',
                requestId: req.id
            });
        }
    }, config.requestTimeout);

    res.on('finish', () => clearTimeout(timeout));
    res.on('close', () => clearTimeout(timeout));
    next();
});

// Request context middleware
app.use((req, res, next) => {
    req.startTime = Date.now();
    res.on('finish', () => {
        const duration = Date.now() - req.startTime;
        logger.info(`${req.method} ${req.url} ${res.statusCode} - ${duration}ms`, {
            requestId: req.id,
            method: req.method,
            url: req.url,
            statusCode: res.statusCode,
            duration,
            ip: req.ip,
            userAgent: req.get('User-Agent')
        });
    });
    next();
});

// Serve uploaded files with security headers
app.use('/uploads', 
    helmet({
        contentSecurityPolicy: false // Allow file serving
    }),
    express.static('uploads', {
        maxAge: '1d', // Cache for 1 day
        etag: true,
        lastModified: true,
        setHeaders: (res, path, stat) => {
            // Set appropriate content type and security headers
            res.set('X-Content-Type-Options', 'nosniff');
            res.set('Cache-Control', 'public, max-age=86400'); // 1 day cache
        }
    })
);

// Health check endpoint with comprehensive status
app.get('/health', async (req, res) => {
    try {
        const healthCheck = {
            status: 'OK',
            timestamp: new Date().toISOString(),
            requestId: req.id,
            uptime: process.uptime(),
            environment: config.nodeEnv,
            version: process.env.npm_package_version || '1.0.0',
            memory: {
                used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024) + ' MB',
                total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024) + ' MB'
            },
            database: 'unknown'
        };

        // Check database health
        try {
            const dbStartTime = Date.now();
            const dbHealth = await database.healthCheck();
            const dbResponseTime = Date.now() - dbStartTime;
            
            healthCheck.database = {
                status: dbHealth ? 'connected' : 'disconnected',
                responseTime: `${dbResponseTime}ms`
            };
        } catch (dbError) {
            logger.warn('Database health check failed:', dbError);
            healthCheck.database = {
                status: 'error',
                error: dbError.message
            };
        }

        // If database is down but server is running, return 200 but indicate degraded service
        const statusCode = healthCheck.database.status === 'connected' ? 200 : 503;
        
        res.status(statusCode).json(healthCheck);

    } catch (error) {
        logger.error('Health check failed:', error);
        res.status(500).json({
            status: 'ERROR',
            timestamp: new Date().toISOString(),
            requestId: req.id,
            error: 'Health check failed'
        });
    }
});

// API routes with versioning
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/survey-rows', surveyRowsRoutes);

// Root endpoint with API documentation
app.get('/', (req, res) => {
    res.json({
        name: 'AMR Sense API',
        version: process.env.npm_package_version || '1.0.0',
        environment: config.nodeEnv,
        timestamp: new Date().toISOString(),
        endpoints: {
            health: '/health',
            auth: '/api/v1/auth',
            surveyRows: '/api/v1/survey-rows'
        },
        documentation: process.env.API_DOCS_URL || '/docs',
        support: {
            email: process.env.SUPPORT_EMAIL,
            url: process.env.SUPPORT_URL
        }
    });
});

// API route not found handler
app.use('/api/*', (req, res) => {
    logger.warn(`API endpoint not found: ${req.method} ${req.url}`, {
        requestId: req.id,
        ip: req.ip
    });
    
    res.status(404).json({
        error: 'API endpoint not found',
        requestId: req.id,
        method: req.method,
        path: req.url
    });
});

// Global error handler
app.use((error, req, res, next) => {
    logger.error('Unhandled error:', error, {
        requestId: req.id,
        method: req.method,
        url: req.url,
        ip: req.ip,
        stack: error.stack
    });

    // Don't leak error details in production
    const errorResponse = {
        error: config.isProduction ? 'Internal server error' : error.message,
        requestId: req.id
    };

    if (!config.isProduction) {
        errorResponse.stack = error.stack;
    }

    res.status(error.statusCode || 500).json(errorResponse);
});

// 404 handler for all other routes
app.use('*', (req, res) => {
    logger.warn(`Route not found: ${req.method} ${req.url}`, {
        requestId: req.id,
        ip: req.ip
    });
    
    res.status(404).json({
        error: 'Route not found',
        requestId: req.id
    });
});

// Graceful shutdown handling
const gracefulShutdown = (signal) => {
    logger.info(`Received ${signal}. Starting graceful shutdown...`);
    
    const server = app.listen(config.port);
    
    server.close((err) => {
        if (err) {
            logger.error('Error during server shutdown:', err);
            process.exit(1);
        }
        
        logger.info('HTTP server closed');
        
        // Close database connection
        database.close()
            .then(() => {
                logger.info('Database connection closed');
                process.exit(0);
            })
            .catch((dbError) => {
                logger.error('Error closing database connection:', dbError);
                process.exit(1);
            });
    });

    // Force shutdown after 30 seconds
    setTimeout(() => {
        logger.error('Forced shutdown after timeout');
        process.exit(1);
    }, 30000);
};

// Handle process signals
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
    logger.error('Uncaught Exception:', error);
    process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
    logger.error('Unhandled Rejection at:', promise, 'reason:', reason);
    process.exit(1);
});

// Start server
const startServer = async () => {
    try {
        // Initialize database connection
        try {
            await database.connect();
            logger.info('Database connected successfully');
        } catch (dbError) {
            logger.warn('Database connection failed, starting server in degraded mode:', dbError.message);
        }

        // Start HTTP server
        const server = app.listen(config.port, "0.0.0.0", () => {
            logger.info(`AMR Sense API Server started successfully`, {
                port: config.port,
                environment: config.nodeEnv,
                nodeVersion: process.version,
                pid: process.pid
            });
            
            console.log(`Server running on http://0.0.0.0:${config.port}`);
            console.log(`Environment: ${config.nodeEnv}`);
            console.log(`Health check: http://0.0.0.0:${config.port}/health`);
        });
        

        // Handle server errors
        server.on('error', (error) => {
            if (error.code === 'EADDRINUSE') {
                logger.error(`Port ${config.port} is already in use`);
            } else {
                logger.error('Server error:', error);
            }
            process.exit(1);
        });

        return server;

    } catch (error) {
        logger.error('Failed to start server:', error);
        process.exit(1);
    }
};

// Start the server
if (require.main === module) {
    startServer();
}

module.exports = app; 