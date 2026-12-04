import { README_MIN_BYTES } from '../config.js';
import {
  isCodeOfConduct,
  isContributing,
  isIssueOrPullRequestTemplate,
  isLicense,
  isReadme,
} from '../paths.js';
import type { Rule } from '../types.js';

export const readmeExists: Rule = {
  id: 'DOC-1',
  title: 'README exists',
  category: 'documentation',
  maxPoints: 8,
  effort: 1,
  method: 'A file named README (any extension) in the root of the repository.',
  limitation: 'A file with this name can still be empty. DOC-2 looks at that.',
  evaluate(repo) {
    const readme = repo.files.find((file) => isReadme(file.path));

    if (readme === undefined) {
      return {
        applicable: true,
        points: 0,
        evidence: 'No README in the repository root',
        advice: 'Add a README.md',
      };
    }

    return { applicable: true, points: 8, evidence: `Found ${readme.path}`, advice: null };
  },
};

export const readmeIsSubstantial: Rule = {
  id: 'DOC-2',
  title: 'README has real content',
  category: 'documentation',
  maxPoints: 7,
  effort: 2,
  method: `The README is at least ${README_MIN_BYTES} bytes. Its size comes from the file tree, the file is not downloaded.`,
  limitation: 'Size is a weak signal: a long README can still say nothing.',
  evaluate(repo) {
    const readme = repo.files.find((file) => isReadme(file.path));

    if (readme === undefined) {
      return { applicable: false, points: 0, evidence: 'No README, see DOC-1', advice: null };
    }

    const size = readme.size ?? 0;

    if (size < README_MIN_BYTES) {
      return {
        applicable: true,
        points: 0,
        evidence: `${readme.path} is ${size} bytes, the minimum is ${README_MIN_BYTES}`,
        advice: 'Describe what the project is for and how to run it',
      };
    }

    return {
      applicable: true,
      points: 7,
      evidence: `${readme.path} is ${size} bytes`,
      advice: null,
    };
  },
};

export const licenseExists: Rule = {
  id: 'DOC-3',
  title: 'License',
  category: 'documentation',
  maxPoints: 4,
  effort: 1,
  method: 'A LICENSE, LICENCE or COPYING file in the root.',
  limitation: 'The content of the license is not checked.',
  evaluate(repo) {
    const license = repo.files.find((file) => isLicense(file.path));

    if (license === undefined) {
      return {
        applicable: true,
        points: 0,
        evidence: 'No license file in the root',
        advice: 'Add a license file',
      };
    }

    return { applicable: true, points: 4, evidence: `Found ${license.path}`, advice: null };
  },
};

export const descriptionAndTopics: Rule = {
  id: 'DOC-4',
  title: 'Description and topics',
  category: 'documentation',
  maxPoints: 3,
  effort: 1,
  method: 'The repository has a description (2 points) and at least one topic (1 point).',
  limitation: 'Only the fact that they are filled in is checked.',
  evaluate(repo) {
    const hasDescription = (repo.description ?? '').trim() !== '';
    const hasTopics = repo.topics.length > 0;
    const points = (hasDescription ? 2 : 0) + (hasTopics ? 1 : 0);
    const missing: string[] = [];

    if (!hasDescription) {
      missing.push('description');
    }

    if (!hasTopics) {
      missing.push('topics');
    }

    return {
      applicable: true,
      points,
      evidence:
        missing.length === 0
          ? `Description and ${repo.topics.length} topic(s) are set`
          : `Missing: ${missing.join(' and ')}`,
      advice:
        missing.length === 0
          ? null
          : `Fill in the ${missing.join(' and ')} in the repository settings`,
    };
  },
};

export const communityFiles: Rule = {
  id: 'DOC-5',
  title: 'Community files',
  category: 'documentation',
  maxPoints: 3,
  effort: 2,
  method:
    'One point each for CONTRIBUTING, CODE_OF_CONDUCT and issue or pull request templates. ' +
    'Optional: a repository with none of them is not scored on this rule at all.',
  limitation: 'Personal projects rarely need them, so they are never counted as a miss.',
  evaluate(repo) {
    const found: string[] = [];

    if (repo.files.some((file) => isContributing(file.path))) {
      found.push('CONTRIBUTING');
    }

    if (repo.files.some((file) => isCodeOfConduct(file.path))) {
      found.push('CODE_OF_CONDUCT');
    }

    if (repo.files.some((file) => isIssueOrPullRequestTemplate(file.path))) {
      found.push('issue or pull request templates');
    }

    if (found.length === 0) {
      return {
        applicable: false,
        points: 0,
        evidence: 'None of these files exist, not scored',
        advice: null,
      };
    }

    return {
      applicable: true,
      points: found.length,
      evidence: `Found ${found.join(', ')}`,
      advice: null,
    };
  },
};

export const documentationRules: Rule[] = [
  readmeExists,
  readmeIsSubstantial,
  licenseExists,
  descriptionAndTopics,
  communityFiles,
];
