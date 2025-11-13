.PHONY: install test clean build deploy

# Python interpreter
PYTHON := python3.11

# Virtual environment
VENV := venv
VENV_BIN := $(VENV)/bin

install:
	$(PYTHON) -m venv $(VENV)
	$(VENV_BIN)/pip install --upgrade pip
	$(VENV_BIN)/pip install -r requirements.txt
	$(VENV_BIN)/pip install -e .

install-dev:
	$(PYTHON) -m venv $(VENV)
	$(VENV_BIN)/pip install --upgrade pip
	$(VENV_BIN)/pip install -r requirements.txt
	$(VENV_BIN)/pip install -e ".[dev]"

test:
	$(VENV_BIN)/pytest

test-coverage:
	$(VENV_BIN)/pytest --cov=supervisor_agent --cov-report=html --cov-report=term

lint:
	$(VENV_BIN)/black --check src/
	$(VENV_BIN)/isort --check-only src/

format:
	$(VENV_BIN)/black src/
	$(VENV_BIN)/isort src/

clean:
	rm -rf $(VENV)
	rm -rf build/
	rm -rf dist/
	rm -rf *.egg-info
	find . -type d -name __pycache__ -exec rm -rf {} +
	find . -type f -name "*.pyc" -delete
	find . -type f -name "*.pyo" -delete

build:
	$(VENV_BIN)/python -m build

# Deploy via CDK (from infrastructure package)
deploy:
	cd ../../../../../packages/infrastructure && npm run build && cdk deploy

.DEFAULT_GOAL := install
