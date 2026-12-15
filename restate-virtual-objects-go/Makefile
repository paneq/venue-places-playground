RESTATE_ADMIN ?= http://localhost:9070
# How the Restate server (in Docker) reaches the Go service running on this machine.
SERVICE_URI ?= http://host.docker.internal:9080

.PHONY: restate run register test test-domain test-api down

restate: ## Start the Restate server in Docker (ingress :8080, admin and web UI :9070)
	docker compose up -d --wait

run: ## Run the Go service serving the Venue virtual object on :9080
	go run .

register: ## Register the Go service with Restate (again after changing handlers)
	@curl -sSf $(RESTATE_ADMIN)/deployments -H 'content-type: application/json' \
		-d '{"uri": "$(SERVICE_URI)", "force": true}' > /dev/null
	@echo "Registered $(SERVICE_URI) with Restate at $(RESTATE_ADMIN)"

test: ## All tests; the API tests start Restate in Docker
	go test ./...

test-domain: ## Domain tests only, no Docker needed
	go test ./internal/domain/...

test-api: ## API tests against a real Restate server in Docker
	go test ./internal/venueobject/...

down: ## Stop the Restate server
	docker compose down
