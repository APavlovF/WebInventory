using Microsoft.EntityFrameworkCore;
using WebInventory.Models;
using WebInventory.Visitors.Models;

namespace WebInventory.Data;

public class EfDbContext(DbContextOptions<EfDbContext> options) : DbContext(options)
{
    public DbSet<Commission> Commissions { get; set; }
    public DbSet<Invitation> Invitations { get; set; }
    public DbSet<Item> Items { get; set; }
    public DbSet<Product> Products { get; set; }
    public DbSet<ProductStock> ProductStocks { get; set; }
    public DbSet<Unit> Units { get; set; }
    public DbSet<UnitStock> UnitStocks { get; set; }
    public DbSet<User> Users { get; set; }
    public DbSet<Visitor> Visitors { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(GetType().Assembly);
        base.OnModelCreating(modelBuilder);
    }
}