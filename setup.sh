#!/bin/bash

echo "🎵 Spotify Queue App Setup"
echo "=========================="
echo ""

# Check if .env exists
if [ ! -f .env ]; then
    echo "Creating .env file from env.example..."
    cp env.example .env
    echo "✅ Created .env file"
    echo "⚠️  Please edit .env and set DATABASE_URL, SESSION_SECRET, ENCRYPTION_KEY and PUBLIC_ORIGIN!"
else
    echo "✅ .env file already exists"
fi

# Install root dependencies
echo ""
echo "Installing root dependencies..."
npm install

# Install client dependencies
echo ""
echo "Installing client dependencies..."
cd client
npm install
cd ..

# Install admin dependencies
echo ""
echo "Installing admin dependencies..."
cd admin
npm install
cd ..

# Install account dependencies
echo ""
echo "Installing account dependencies..."
cd auth
npm install
cd ..

echo ""
echo "✅ Setup complete!"
echo ""
echo "Next steps:"
echo "1. Edit .env and set DATABASE_URL, SESSION_SECRET, ENCRYPTION_KEY and PUBLIC_ORIGIN"
echo "2. Run 'npm run dev' for development"
echo "3. Or run 'docker compose up -d --build' for production
echo "4. Open /account/ to create your admin account""
echo ""

