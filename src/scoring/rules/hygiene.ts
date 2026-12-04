import {
  MANIFESTS,
  isCommittedArtifact,
  isGitignore,
  isSecretPath,
  lockfilesFor,
} from '../paths.js';
import type { Rule } from '../types.js';

export const hasGitignore: Rule = {
  id: 'HYG-1',
  title: '.gitignore',
  category: 'hygiene',
  maxPoints: 4,
  effort: 1,
  method: 'A .gitignore file in the root.',
  limitation: 'Its content is not checked.',
  evaluate(repo) {
    if (repo.files.some((file) => isGitignore(file.path))) {
      return { applicable: true, points: 4, evidence: 'Found .gitignore', advice: null };
    }

    return {
      applicable: true,
      points: 0,
      evidence: 'No .gitignore in the root',
      advice: 'Add a .gitignore so build output and secrets stay out of git',
    };
  },
};

export const hasLockfile: Rule = {
  id: 'HYG-2',
  title: 'Lock file',
  category: 'hygiene',
  maxPoints: 3,
  effort: 1,
  method:
    'If the root has a package manifest (package.json, Cargo.toml, go.mod and similar), the matching lock file must be there too. ' +
    'Not scored without a manifest or for documents and configuration.',
  limitation: 'Only manifests in the root are looked at.',
  evaluate(repo) {
    if (repo.repoType !== 'code') {
      return {
        applicable: false,
        points: 0,
        evidence: `A ${repo.repoType} repository`,
        advice: null,
      };
    }

    const manifest = MANIFESTS.find(
      (name) => lockfilesFor(name).length > 0 && repo.files.some((file) => file.path === name),
    );

    if (manifest === undefined) {
      return {
        applicable: false,
        points: 0,
        evidence: 'No package manifest in the root',
        advice: null,
      };
    }

    const lock = lockfilesFor(manifest).find((name) =>
      repo.files.some((file) => file.path === name),
    );

    if (lock !== undefined) {
      return { applicable: true, points: 3, evidence: `${manifest} has ${lock}`, advice: null };
    }

    return {
      applicable: true,
      points: 0,
      evidence: `${manifest} has no lock file`,
      advice: 'Commit the lock file so installs are reproducible',
    };
  },
};

export const noCommittedArtifacts: Rule = {
  id: 'HYG-3',
  title: 'No node_modules or dist in git',
  category: 'hygiene',
  maxPoints: 4,
  effort: 1,
  method: 'No path in the tree goes through a node_modules or dist folder.',
  limitation: 'Other generated folders are not recognised.',
  evaluate(repo) {
    const artifact = repo.files.find((file) => isCommittedArtifact(file.path));

    if (artifact === undefined) {
      return {
        applicable: true,
        points: 4,
        evidence: 'No committed node_modules or dist',
        advice: null,
      };
    }

    return {
      applicable: true,
      points: 0,
      evidence: `Found ${artifact.path}`,
      advice: 'Remove it from git and add the folder to .gitignore',
    };
  },
};

export const noSecretFiles: Rule = {
  id: 'HYG-4',
  title: 'No suspicious files',
  category: 'hygiene',
  maxPoints: 4,
  effort: 1,
  method:
    'No .env files (templates like .env.example are fine), *.pem, *.key, *.p12, *.pfx, id_rsa and similar. Only file names are checked, never the content.',
  limitation:
    'Secrets inside ordinary files are not found, and a file with such a name can be harmless.',
  evaluate(repo) {
    const suspicious = repo.files.find((file) => isSecretPath(file.path));

    if (suspicious === undefined) {
      return { applicable: true, points: 4, evidence: 'No suspicious file names', advice: null };
    }

    return {
      applicable: true,
      points: 0,
      evidence: `Found ${suspicious.path}`,
      advice: 'Remove the file from git history and rotate the secret it holds',
    };
  },
};

export const hygieneRules: Rule[] = [
  hasGitignore,
  hasLockfile,
  noCommittedArtifacts,
  noSecretFiles,
];
