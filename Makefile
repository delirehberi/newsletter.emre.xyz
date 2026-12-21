SHELL := /bin/bash
.ONESHELL:

define NVM_EXEC
export NVM_DIR="$$HOME/.nvm"
[ -s "$$NVM_DIR/nvm.sh" ] && . "$$NVM_DIR/nvm.sh"
nvm use 22 >/dev/null 2>&1 || nvm use >/dev/null 2>&1
export PATH="$$NVM_BIN:$$PATH"
export pnpm_config_pm_on_fail="ignore"
if [ ! -w "$$HOME" ] || [ ! -d "$$HOME/.local" -a ! -w "$$HOME" ]; then \
	export pnpm_config_store_dir="/tmp/pnpm-store"; \
	export pnpm_config_state_dir="/tmp/pnpm-state"; \
	export pnpm_config_cache_dir="/tmp/pnpm-cache"; \
	export pnpm_config_data_dir="/tmp/pnpm-data"; \
fi
if [ -f "$(CURDIR)/.env" ]; then set -a; . "$(CURDIR)/.env"; set +a; fi
endef

.PHONY: all check dev build test test-watch test-security audit lint typecheck db-generate db-migrate-local db-migrate-remote deploy deploy-worker deploy-web deploy-db secret-check clean install

all: build

check: lint build test

install:
	@$(NVM_EXEC)
	pnpm install

dev:
	@$(NVM_EXEC)
	pnpm dev

build:
	@$(NVM_EXEC)
	pnpm build

test:
	@$(NVM_EXEC)
	pnpm test

test-watch:
	@$(NVM_EXEC)
	pnpm test:watch

test-security:
	@$(NVM_EXEC)
	pnpm test:security

audit:
	@$(NVM_EXEC)
	pnpm audit

lint: typecheck

typecheck:
	@$(NVM_EXEC)
	pnpm typecheck

db-generate:
	@$(NVM_EXEC)
	pnpm db:generate

db-migrate-local:
	@$(NVM_EXEC)
	pnpm db:migrate:local

db-migrate-remote:
	@$(NVM_EXEC)
	pnpm db:migrate:remote

deploy-db: db-migrate-remote

deploy-worker:
	@$(NVM_EXEC)
	pnpm --filter @nostr-newsletter/worker deploy

deploy-web:
	@$(NVM_EXEC)
	pnpm --filter @nostr-newsletter/web build

deploy:
	@$(NVM_EXEC)
	$(MAKE) deploy-db
	$(MAKE) deploy-worker
	$(MAKE) deploy-web

secret-check:
	@$(NVM_EXEC)
	@echo "Checking required environment variables and secrets..."
	@node -e "const s = process.env.APP_SECRET; if (!s) { console.warn('Note: APP_SECRET is not set locally. In production, set it via: wrangler secret put APP_SECRET'); } else if (!/^[0-9a-fA-F]{64}$$/.test(s)) { console.error('APP_SECRET must be a 64-character hex string (generate one with: openssl rand -hex 32)'); process.exit(1); } else { console.log('APP_SECRET format is valid.'); }"

clean:
	@$(NVM_EXEC)
	pnpm clean
