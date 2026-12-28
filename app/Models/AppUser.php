<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class AppUser extends Model
{
    protected $table = 'app_users';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = ['id', 'username', 'role', 'label', 'password_hash'];

    public function toPublicArray(): array
    {
        return [
            'id' => $this->id,
            'username' => $this->username,
            'role' => $this->role === 'owner' ? 'owner' : 'kasir',
            'label' => $this->label ?: ($this->role === 'owner' ? 'Owner Toko' : 'Kasir'),
        ];
    }
}
