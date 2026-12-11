# Hidespot360

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 19.2.18.

## Development server

Before starting the development server, if the local environment file does not exist, create it from the safe example and configure a restricted Mapillary token and the Supabase Publishable key:

```powershell
if (-not (Test-Path src/environments/environment.development.ts)) {
  Copy-Item src/environments/environment.example.ts src/environments/environment.development.ts
}
```

`environment.development.ts` is ignored by Git. Set `supabaseKey` to the project's `sb_publishable_...` key in that file; the Supabase URL is already provided. The development build replaces `environment.ts` with this file. Production builds use the placeholders in `environment.ts`; configure valid public client keys before deployment. These client-side keys are included in browser bundles, so use publishable keys only and restrict provider access to the intended origins.

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Karma](https://karma-runner.github.io) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
