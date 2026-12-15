SHELL := /bin/bash
# Use the Node.js version from .nvmrc when nvm is installed (the default Node may be too old).
WITH_NODE := { [ -s "$${NVM_DIR:-$$HOME/.nvm}/nvm.sh" ] && . "$${NVM_DIR:-$$HOME/.nvm}/nvm.sh" && nvm use >/dev/null; true; } &&

.PHONY: setup dev test test-cloudflare test-restate test-ui test-contract down help

help: ## Show this help
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-16s %s\n", $$1, $$2}'

setup: ## Install dependencies of all projects
	cd cloudflare-durable-object-ts && $(WITH_NODE) npm ci
	cd ui && $(WITH_NODE) npm ci
	cd restate-virtual-objects-go && go mod download

dev: ## Run everything: Restate + Go service, Cloudflare Worker, UI on http://localhost:5173
	./scripts/dev.sh

test: test-cloudflare test-restate test-ui ## Domain, API and UI tests (Restate API tests need Docker)

test-cloudflare: ## Cloudflare: domain tests (Node) and API tests (workerd)
	cd cloudflare-durable-object-ts && $(WITH_NODE) npm test

test-restate: ## Restate: domain tests and API tests (Restate in Docker)
	cd restate-virtual-objects-go && go test ./...

test-ui: ## UI: components and client, with a fake backend
	cd ui && $(WITH_NODE) npm test

test-contract: ## The same API contract suite against both running backends (run `make dev` first)
	cd ui && $(WITH_NODE) npm run test:contract

down: ## Stop the Restate server
	$(MAKE) -C restate-virtual-objects-go down
