<?php

declare(strict_types=1);

namespace App\Console\Commands;

use Database\Seeders\DatabaseSeeder;
use Database\Seeders\ShowcaseDataSeeder;
use Illuminate\Console\Command;

class SeedDemoCommand extends Command
{
    protected $signature = 'app:seed-demo
                            {--fresh : Drop all tables and re-run migrations before seeding}
                            {--force : Force seeding in production when ADMIN_EMAIL and ADMIN_PASSWORD are set}';

    protected $description = 'Seed reference datasets and complete 90-day demo data for User & Admin dashboards.';

    public function handle(): int
    {
        if (app()->isProduction() && !$this->option('force')) {
            $this->error('In production, pass --force (with ADMIN_EMAIL and ADMIN_PASSWORD set) to run app:seed-demo.');
            return self::FAILURE;
        }

        if ($this->option('fresh')) {
            $this->info('Running migrate:fresh --force...');
            $this->call('migrate:fresh', ['--force' => true]);
        }

        $this->info('Seeding reference datasets, accounts, and 90-day showcase data (DatabaseSeeder)...');
        $this->call('db:seed', [
            '--class' => DatabaseSeeder::class,
            '--force' => true,
        ]);

        $adminEmail = strtolower(trim((string) env('ADMIN_EMAIL', app()->isProduction() ? '' : 'admin@fittrack.vn')));
        $adminPassword = (string) env('ADMIN_PASSWORD', app()->isProduction() ? '' : 'Admin@123456');

        $rows = [];
        if ($adminEmail !== '' && $adminPassword !== '') {
            $rows[] = ['Admin + Demo Data', $adminEmail, '(from ADMIN_PASSWORD)', 'User App + Admin Console (/admin)'];
        }
        if (!app()->isProduction()) {
            $rows[] = ['Local Demo Account', ShowcaseDataSeeder::DEMO_EMAIL, ShowcaseDataSeeder::DEMO_PASSWORD, 'User App + Admin Console (/admin)'];
        }

        $this->newLine();
        $this->table(['Account Type', 'Email', 'Password', 'Access'], $rows);
        $this->comment('To remove demo records without touching real data: php artisan app:clear-showcase-data');

        return self::SUCCESS;
    }
}
