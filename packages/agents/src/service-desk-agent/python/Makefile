.PHONY: install test clean build deploy

install:
	pip install -e ".[dev]"

test:
	pytest tests/ -v

clean:
	rm -rf build/ dist/ *.egg-info
	find . -type d -name __pycache__ -exec rm -rf {} +
	find . -type f -name "*.pyc" -delete

build:
	python -m build

deploy:
	# Deployment handled by CDK
	@echo "Use CDK to deploy the agent"
