#!/usr/bin/env node
import { runStyle, runVitePlus } from './runner.ts';

process.exitCode = runStyle(process.argv.slice(2), runVitePlus);
